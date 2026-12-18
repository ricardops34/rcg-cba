#include "totvs.ch"

// Sentido e status sao escritos como literal no ponto de uso, com o comentario
// na frente - quem documenta os valores e o combo do campo no SX3:
//
//    ZZ_TIPO     "S" saida (ERP -> plataforma)   "E" entrada (plataforma -> ERP)
//    ZZ_STATUS   "1" pendente         "2" executada    "3" erro
//    ZY_STATUS   "1" nao processado   "2" processado   "3" erro
//
// Os ajustes sao parametros, lidos com GetMV onde sao usados (SuperGetMV nao: guarda cache e a troca so vale reiniciando o AppServer):
//
//    MV_BJAPI03  Habilita a integracao (S/N)
//    MV_BJAPI10  NAO E MAIS LIDO (26/09/2026). Fila com mensagens e sem marca e
//                carga inicial que nao terminou: refaz a carga do corte
//                (MV_BJAPI14), em vez de recuar dias e perder o resto

/*/{Protheus.doc} BJPLA003
Coleta dos dados do ERP para envio a Plataforma BJ.
@type    function
@author  Ricardo P Sotomayor
@since   01/09/2026
/*/

// ===========================================================================
// VARREDURA
// ===========================================================================

/*/{Protheus.doc} BJVARRE
Varre as entidades e enfileira o que mudou.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   xEntid  , variant  , Id da entidade (character) ou lista de IDs (array). Vazio varre o catalogo ativo
@param   cChave  , character, Chave unica a reprocessar. Ignora a marca d'agua
@param   dDataDe , date     , Data inicial opcional (ignora corte e usa inicio do dia em UTC)
@param   dDataAte, date     , Data final opcional (limite ate o fim do dia em UTC)
@param   oProcess, object   , MsNewProcess do monitor, para as reguas. Nil no agendamento
@param   lEnvDel , logical  , .T. manda o que foi excluido na origem como DELETE. .F. filtra o D_E_L_E_T_ e nao manda exclusao nenhuma. Default .T.
@return  array, {nLidos, nEnfileirados, nEntidades, nErros, cLote, cFalhas, aLotes, aClsErro}. cLote e o primeiro lote aberto; aLotes, todos (a coleta abre um por entidade e por fatia de MV_BJAPI12). cFalhas lista, uma por linha, cada erro com a entidade e o motivo; aClsErro, os pesos das classes com erro (vao para o MV_BJAPI15)
@example aTot := U_BJVARRE("produtos", "", Date() - 7, Date())
/*/
User Function BJVARRE(xEntid, cChave, dDataDe, dDataAte, oProcess, lEnvDel)

	Local aTotal    := {0, 0, 0, 0, "", "", {}, {}}
	Local aCat      := U_BJCATALO()
	Local nX        := 0
	Local aLote     := {}
	Local aCodLotes := {}
	Local nMaxLote  := 0
	Local nPeso     := 0
	Local lPesoCarga := .F.
	Local lEnvDelLe  := .T.
	Local cFalhas   := ""
	Local aFalhas   := {}
	Local aOrdem    := {}
	Local cAgora    := ""
	Local dAgora    := CToD("")
	Local nAgora    := 0
	Local cMarcaNova := ""
	Local cMarca    := ""
	Local cQuerySeq := ""
	Local cAliasSeq := ""
	Local oStmtSeq  := Nil
	Local nSeg      := Seconds()
	Local cTrava    := ""
	Local lCarga    := .F.
	Local aVarrer   := {}

	// Agendamento: o Schedule passa {empresa, filial, ...} no PRIMEIRO
	// parametro. Aqui array tambem e lista de entidades (os grupos do monitor),
	// e o que separa os dois e o conteudo: lista de entidades traz ids do
	// catalogo, e "01" nao e um. Separar pelo ambiente (cFilAnt) nao servia - o
	// Schedule pode chegar com ambiente aberto, e ai o {"01", "01"} era varrido
	// como duas entidades inexistentes: a coleta rodava e nao lia nada.
	If ValType(xEntid) == "A" .And. Len(xEntid) >= 2 .And. ValType(xEntid[1]) == "C" .And. ;
		aScan(aCat, {|c| c[1] == AllTrim(xEntid[1])}) == 0
		U_BJAMBIENTE(xEntid[1], xEntid[2])
		xEntid := ""
	EndIf

	Default xEntid   := ""
	Default cChave   := ""
	Default dDataDe  := CToD("//")
	Default dDataAte := CToD("//")
	Default lEnvDel  := .T.

	// Primeira linha de toda rotina agendavel. Agendamento cadastrado como Job
	// e lancado pelo agente do Schedule via WFLAUNCHER, SEM ambiente: cFilAnt
	// nem existe, e a proxima leitura de parametro cai em "CFILANT".
	U_BJAMBIENTE()

	// ConOut e nao so FwLogMsg: neste servidor o FwLogMsg nao chega ao
	// console.log, e sem isto nao ha como saber se o agendamento chegou aqui e
	// por onde saiu.
	ConOut("[BJPLA] U_BJVARRE inicio - thread " + cValToChar(ThreadId()) + ;
		" - empresa/filial " + cEmpAnt + "/" + cFilAnt + ;
		" - entidades: " + Iif(ValType(xEntid) == "A", cValToChar(Len(xEntid)) + " na lista", "'" + cValToChar(xEntid) + "'"))

	If !AllTrim(Upper(GetMV("MV_BJAPI03"))) == "S"
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Integracao BJ desabilitada (MV_BJAPI03). Nada a varrer.", 0, 0, {})
		ConOut("[BJPLA] U_BJVARRE saiu - MV_BJAPI03 = '" + cValToChar(GetMV("MV_BJAPI03")) + "', integracao desabilitada")
		Return aTotal

	EndIf

	// Uma coleta por vez, venha do agendamento ou do monitor: os dois chamam
	// esta funcao. A trava e por nome (LockByName): o servidor a solta quando a thread termina,
	// mesmo que caia com erro - nao sobra trava para apagar a mao.
	cTrava := "BJPLA_COLETA"

	If !LockByName(cTrava, .T., .F.)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Coleta ja em andamento. Chamada ignorada.", 0, 0, {})
		ConOut("[BJPLA] U_BJVARRE saiu - trava BJPLA_COLETA ocupada: outra coleta em andamento (monitor ou agendamento)")
		Return aTotal
	EndIf

	// A hora vem em UTC porque o S_T_A_M_P_ e escrito pelo gatilho do DBAccess em UTC.
	// Um instante so para o lote inteiro - todas as entidades varridas nesta chamada
	// usam o mesmo corte.
	dAgora := Date()
	nAgora := Seconds()
	cAgora := Left(StrTran(StrTran(FWTimeStamp(6, dAgora, Time()), "T", " "), "Z", ""), 19)

	// A marca que esta coleta vai gravar e o inicio dela MENOS 10 minutos, para
	// a proxima reler esse trecho (decisao do usuario, 26/09/2026). Cobre dois
	// jeitos de perder registro em silencio: o relogio do AppServer (cAgora)
	// adiantado em relacao ao do banco (S_T_A_M_P_), e a transacao longa do
	// Protheus que grava antes do cAgora e so confirma depois da consulta da
	// entidade. O que for lido de novo nao duplica: a API faz upsert pela chave e
	// o envio marca a mensagem mais antiga como superada (BJSuperada, BJPLA004).
	cMarcaNova := U_BJMARGEM(dAgora, nAgora)

	If !Empty(dDataDe)
		// Data inicial informada pelo usuario: inicio do dia em UTC, ignora a marca.
		cMarca := Left(StrTran(StrTran(FWTimeStamp(6, dDataDe, "00:00:00"), "T", " "), "Z", ""), 19)
	Else
		// Marca d'agua do ultimo processamento VALIDO - aquele que varreu o catalogo
		// inteiro sem erro. So esses gravam ZY_MARCA, entao a marca preenchida e o
		// proprio atestado de validade; o envio nao entra nessa conta, porque uma
		// mensagem que falhou continua na fila do lote dela e sera reenviada de la.
		//
		// A marca guardada e o CORTE da coleta, nao o fim dela: a das 10:00 que
		// terminou 10:30 grava 10:00, e a proxima varre (10:00, 11:00]. Gravasse
		// 10:30, tudo que mudou durante a propria varredura ficaria sem coletar.
		cQuerySeq := "SELECT ZY_MARCA "
		cQuerySeq += "  FROM " + RetSqlName("SZY") + " SZY "
		cQuerySeq += " WHERE SZY.D_E_L_E_T_ = ' ' "
		cQuerySeq += "   AND SZY.ZY_FILIAL  = ? "
		cQuerySeq += "   AND SZY.ZY_MARCA   <> ? "
		cQuerySeq += " ORDER BY SZY.ZY_CODIGO DESC "

		oStmtSeq := FWExecStatement():New(ChangeQuery(cQuerySeq))
		oStmtSeq:SetString(1, xFilial("SZY"))
		oStmtSeq:SetString(2, "")
		cAliasSeq := oStmtSeq:OpenAlias()

		If (cAliasSeq)->(!Eof())
			cMarca := AllTrim((cAliasSeq)->ZY_MARCA)
		EndIf

		(cAliasSeq)->(dbCloseArea())
		oStmtSeq:Destroy()

		// Sem marca e carga inicial - e so a falta dela decide (28/09/2026). Antes
		// a fila sem mensagem de saida tambem contava como carga, mesmo com marca
		// gravada; com a carga por arquivo (U_BJCARGARQ, BJPLA004) a SZZ fica
		// vazia DE PROPOSITO e so a marca diz que a plataforma ja tem os dados.
		// Fila com mensagens e sem marca e a carga pela fila que nao terminou -
		// com a coleta fracionada, a marca so vai no ultimo lote, e ela caiu
		// antes dele. Refaz a carga, do mesmo corte. Recuar MV_BJAPI10 dias
		// (como era) perdia em silencio tudo que a carga nao chegou a ler e
		// nao mudou nesse intervalo. Reler o que ja estava na fila nao duplica
		// nada na plataforma: a mensagem antiga e marcada superada pela nova
		// no envio (BJSuperada, BJPLA004), sem sair.
		If Empty(cMarca) .Or. Len(cMarca) < 10
			ConOut("[BJPLA] U_BJVARRE sem marca d'agua: carga inicial (ou a anterior nao terminou)")
			cMarca := ""
			lCarga := .T.
		EndIf
	EndIf

	If lCarga
		// Data de corte da carga inicial (MV_BJAPI14) - a mesma regra da carga
		// por arquivo, por isso numa funcao so. Vazio, le a origem inteira.
		cMarca := U_BJCORTE("U_BJVARRE")
	EndIf

	// Os lotes (SZY) nao abrem mais aqui, um por chamada. Cada lote tem UMA
	// classe de entidade e no maximo MV_BJAPI12 mensagens; o peso (ZY_PRIOR) sai
	// do catalogo - coluna 8 no dia a dia, 9 na carga. Abrem sob demanda, na
	// primeira mensagem, para coleta que nao achou nada nao deixar lote vazio.
	// Ver docs/planos/2026-09-26-filas-prioridade-integracao.md.
	nMaxLote := GetMV("MV_BJAPI12")

	If nMaxLote <= 0
		nMaxLote := 2000
	EndIf

	// Carga pesa menos que o dia a dia da mesma classe: sem marca (carga
	// inicial), com periodo, ou uma entidade/grupo inteiro pedido no monitor. A
	// recoleta de UMA chave e o usuario esperando por ela - vai como dia a dia,
	// tenha ou nao data. O Gerar do monitor abre com as datas preenchidas (hoje)
	// e, com chave, o mapeador nem as usa; contadas como periodo, a chave caia
	// no peso de carga e esperava o fim da fila (vendedor 000038, lote 013517,
	// 26/11/2026: 1h30 parado).
	If Empty(cChave)
		lPesoCarga := lCarga .Or. !Empty(dDataDe) .Or. !Empty(dDataAte) .Or. !Empty(xEntid)
	Else
		lPesoCarga := .F.
	EndIf

	// Carga inicial nao le excluido: a plataforma esta vazia, nao ha o que
	// excluir la. Os mapeadores so filtravam o D_E_L_E_T_ com a marca vazia;
	// com o corte (MV_BJAPI14) a carga tem marca, era lida como incremental e
	// mandava cada excluido desde o corte como POST + DELETE - trabalho jogado
	// fora. So a LEITURA muda (lEnvDelLe): a regra da marca continua olhando o
	// lEnvDel pedido, senao a carga nunca gravaria marca e se repetiria sempre.
	lEnvDelLe := lEnvDel .And. !lCarga

	ConOut("[BJPLA] U_BJVARRE marca '" + cMarca + "'" + Iif(lCarga, " (carga inicial, sem excluidos)", "") + ;
		" - peso " + Iif(lPesoCarga, "de carga", "do dia a dia") + " - lote de ate " + cValToChar(nMaxLote))

	// Primeiro as entidades que esta chamada varre, para a regua saber o total
	For nX := 1 To Len(aCat)

		// Lista de entidades (grupo). Lista VAZIA e o "Todos": nao e um grupo sem
		// nenhuma entidade, e sim a ausencia de recorte - cai no catalogo ativo
		// inteiro, logo abaixo.
		If ValType(xEntid) == "A" .And. Len(xEntid) > 0
			If aScan(xEntid, {|cId| cId == aCat[nX][1]}) == 0
				Loop
			EndIf
		ElseIf ValType(xEntid) == "C" .And. !Empty(xEntid) .And. !(aCat[nX][1] == xEntid)
			Loop
		EndIf

		// Sem entidade explicita, respeita a marcacao de ativo do catalogo
		If Empty(xEntid) .And. !aCat[nX][5]
			Loop
		EndIf

		aAdd(aVarrer, aCat[nX])

	Next nX

	// A coleta anda pela PRIORIDADE, por lote/classe (decisao do usuario,
	// 26/09/2026): primeiro a classe que teve erro na ultima coleta
	// (MV_BJAPI15, gravado no fim dela), depois as demais do maior peso para o
	// menor, e dentro da classe na ordem do catalogo. Cada lote tem uma
	// entidade so; a ordem por classe so decide quem e coletado antes.
	// A chave de ordenacao e montada antes, em aOrdem: um bloco aninhado dentro
	// do aSort nao enxerga o x do bloco de fora ("variable does not exist X").
	cFalhas := AllTrim(GetMV("MV_BJAPI15"))
	aFalhas := {}

	If !Empty(cFalhas)
		aFalhas := StrTokArr2(cFalhas, ",", .F.)
		ConOut("[BJPLA] U_BJVARRE comecando pelos lotes (classes de peso) com erro na ultima coleta: " + cFalhas)
	EndIf

	aOrdem := {}

	For nX := 1 To Len(aVarrer)
		// {falhou (0 primeiro), peso (maior primeiro), posicao no catalogo, entidade}
		nPeso := aVarrer[nX][8]
		aAdd(aOrdem, {Iif(aScan(aFalhas, {|c| Val(c) == nPeso}) > 0, 0, 1), nPeso, nX, aVarrer[nX]})
	Next nX

	aSort(aOrdem, , , {|x, y| ;
		Iif(x[1] != y[1], x[1] < y[1], ;
		Iif(x[2] != y[2], x[2] > y[2], x[3] < y[3])) ;
	})

	aVarrer := {}

	For nX := 1 To Len(aOrdem)
		aAdd(aVarrer, aOrdem[nX][4])
	Next nX

	// Regua 1 por entidade, regua 2 pelos registros dela (em BJVarreEnt). So o
	// monitor passa oProcess; no agendamento nao ha tela.
	If ValType(oProcess) == "O"
		oProcess:SetRegua1(Len(aVarrer))
	EndIf

	// aLote = {cCodigo, nPeso, nEnfileiradas, nErros}: o lote aberto agora. O
	// codigo fica vazio ate a primeira mensagem (BJVarreEnt abre sob demanda).
	aLote := {"", 0, 0, 0}

	For nX := 1 To Len(aVarrer)

		If ValType(oProcess) == "O"
			If oProcess:lEnd
				FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Varredura interrompida pelo usuario no lote " + aLote[1], 0, 0, {})
				Exit
			EndIf
			oProcess:IncRegua1(aVarrer[nX][2] + " - " + cValToChar(nX) + " de " + cValToChar(Len(aVarrer)) + "...")
		EndIf

		// Peso do lote: o da classe da entidade (coluna 8 no dia a dia, 9 na carga)
		nPeso := Iif(lPesoCarga, aVarrer[nX][9], aVarrer[nX][8])

		// Um lote, UMA entidade (decisao do usuario, 26/09/2026): comecou outra
		// entidade, fecha o lote que estava aberto - mesmo que a classe (peso)
		// seja a mesma. A entidade pode ocupar varios lotes (fatias de
		// MV_BJAPI12), mas um lote nunca mistura duas.
		If !Empty(aLote[1])
			BJFechaCol(aLote)
			aLote := {"", 0, 0, 0}

			// Fechou um lote: esta pronto, libera para o envio e segue gerando
			BJLibera()
		EndIf

		aLote[2] := nPeso

		BJVarreEnt(aVarrer[nX], cChave, @aTotal, dDataAte, aLote, aCodLotes, nMaxLote, cAgora, cMarca, oProcess, lEnvDelLe)

	Next nX

	If !Empty(aLote[1])
		BJFechaCol(aLote)
		BJLibera()   // o ultimo lote tambem sai sem esperar o proximo agendamento
	EndIf

	// A marca e UMA para o catalogo inteiro: a proxima coleta le todas as
	// entidades a partir dela. Entao so a grava a coleta que cobriu a janela
	// inteira - sem erro, catalogo todo (xEntid vazio: "" ou {}), com os
	// deletados e sem recorte de chave ou periodo. Um Gerar de um grupo, uma
	// entidade ou um Reenviar gravavam a marca, e o que mudou nas OUTRAS
	// entidades desde a marca anterior nunca mais era coletado.
	// Com a coleta fracionada ela vai no ULTIMO lote, gravada so depois de tudo
	// fechado: se a thread cair no meio, nao ha marca e a janela e relida (o
	// envio descarta a mensagem repetida - ver BJSuperada no BJPLA004).
	// Coleta que nao achou nada abre um lote vazio so para guardar a marca.
	// O envio nao entra nessa conta: mensagem que falhar fica na fila do lote.
	If aTotal[4] == 0 .And. Empty(xEntid) .And. lEnvDel .And. ;
		Empty(cChave) .And. Empty(dDataDe) .And. Empty(dDataAte)

		If Len(aCodLotes) == 0
			aLote := {U_BJABRELT(0), 0, 0, 0}
			aAdd(aCodLotes, aLote[1])
			BJFechaCol(aLote)
		EndIf

		dbSelectArea("SZY")
		SZY->(dbSetOrder(1))   // ZY_FILIAL + ZY_CODIGO

		If SZY->(dbSeek(xFilial("SZY") + aCodLotes[Len(aCodLotes)]))
			RecLock("SZY", .F.)
			SZY->ZY_MARCA := cMarcaNova   // inicio - 10 min: a proxima coleta rele esse trecho
			SZY->(MsUnlock())
		EndIf

	EndIf

	// As classes (lotes) que falharam agora: a proxima coleta comeca por elas. So a
	// coleta do catalogo inteiro regrava a lista - um Gerar de uma entidade nao
	// sabe das outras, e apagaria a falha delas.
	If Empty(xEntid)
		cFalhas := ""
		For nX := 1 To Len(aTotal[8])
			cFalhas += Iif(Empty(cFalhas), "", ",") + cValToChar(aTotal[8][nX])
		Next nX
		PutMV("MV_BJAPI15", cFalhas)
	EndIf

	// Quem chamou precisa saber que lotes esta coleta abriu, para drenar so eles
	If Len(aCodLotes) > 0
		aTotal[5] := aCodLotes[1]
	EndIf
	aTotal[7] := aCodLotes

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Varredura concluida - " + cValToChar(Len(aCodLotes)) + " lotes - lidos: " + cValToChar(aTotal[1]) + ;
		" enfileirados: " + cValToChar(aTotal[2]) + ;
		" entidades: " + cValToChar(aTotal[3]) + ;
		" erros: " + cValToChar(aTotal[4]) + " - " + cValToChar(Round(Seconds() - nSeg, 2)) + "s", 0, 0, {})

	ConOut("[BJPLA] U_BJVARRE fim - " + cValToChar(Len(aCodLotes)) + " lotes" + ;
		Iif(Len(aCodLotes) > 0, " (" + aCodLotes[1] + " a " + aCodLotes[Len(aCodLotes)] + ")", "") + ;
		" - entidades: " + cValToChar(aTotal[3]) + ;
		" lidos: " + cValToChar(aTotal[1]) + " enfileirados: " + cValToChar(aTotal[2]) + " erros: " + cValToChar(aTotal[4]))

	UnLockByName(cTrava, .T., .F.)

Return aTotal

/*/{Protheus.doc} SchedDef
Define as rotinas deste fonte como agendaveis pelo Schedule do Protheus.
@type    Static Function
@author  Ricardo P Sotomayor
@since   17/09/2026
@return  array, Parametros do agendamento
/*/
Static Function SchedDef()

	Local aParam := {"R", "", "", {"T"}, ""}

Return aParam


/*/{Protheus.doc} BJMARGEM
A marca d'agua que uma coleta grava: o inicio dela MENOS 10 minutos, em UTC,
no formato da ZY_MARCA. A proxima coleta rele esse trecho (decisao do
usuario, 26/09/2026) - cobre o relogio do AppServer adiantado em relacao ao
do banco e a transacao longa que grava antes do inicio e so confirma depois.
Usada pela coleta (U_BJVARRE) e pela carga por arquivo (U_BJCARGARQ).
@type    User Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   dAgora, date   , Data do inicio da coleta
@param   nAgora, numeric, Seconds() do inicio da coleta
@return  character, AAAA-MM-DD HH:MM:SS em UTC
@example cMarca := U_BJMARGEM(Date(), Seconds())
/*/
User Function BJMARGEM(dAgora, nAgora)

	Local nMargem := nAgora - 600   // 10 minutos
	Local dMargem := dAgora
	Local cHrMarg := ""

	If nMargem < 0
		dMargem := dAgora - 1
		nMargem += 86400
	EndIf

	cHrMarg := StrZero(Int(nMargem / 3600), 2) + ":" + StrZero(Int((nMargem % 3600) / 60), 2) + ":" + StrZero(Int(nMargem % 60), 2)

Return Left(StrTran(StrTran(FWTimeStamp(6, dMargem, cHrMarg), "T", " "), "Z", ""), 19)

/*/{Protheus.doc} BJCORTE
Data de corte da carga inicial (MV_BJAPI14), no formato da ZY_MARCA: a carga
le so o que foi incluido ou alterado a partir dela, pelo S_T_A_M_P_ - decisao
do usuario em 26/09/2026. Vazio, a carga le a origem inteira.
ATENCAO: o corte vale para TODAS as entidades. Cliente, produto ou preco sem
alteracao desde antes do corte nao sobem, e titulo EM ABERTO emitido antes
dele tambem nao - so entram quando forem alterados, ou por um Gerar com
periodo.
Cadastrado como caractere, no formato da ZY_MARCA (AAAA-MM-DD, com hora
opcional, em UTC como o S_T_A_M_P_); DD/MM/AAAA tambem e aceito. Se um dia
for trocado para tipo D, a data vale igual.
Usada pela coleta (U_BJVARRE) e pela carga por arquivo (U_BJCARGARQ): as duas
cargas precisam ler o mesmo recorte.
@type    User Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   cQuem, character, Rotina que pediu, so para o console
@return  character, AAAA-MM-DD HH:MM:SS em UTC, ou vazio (origem inteira)
@example cMarca := U_BJCORTE("U_BJVARRE")
/*/
User Function BJCORTE(cQuem)

	Local cMarca    := ""
	Local dCorte    := CToD("")
	Local xCorte    := GetMV("MV_BJAPI14")
	Local cCorteTxt := ""
	Local lCorteOk  := .F.
	Local cCh       := ""
	Local nY        := 0

	Default cQuem := FunName()

	If ValType(xCorte) == "D"
		dCorte := xCorte
	ElseIf ValType(xCorte) == "C" .And. !Empty(xCorte)
		xCorte := AllTrim(xCorte)
		If "/" $ xCorte
			dCorte := CToD(xCorte)
		ElseIf Len(xCorte) >= 10
			// O valor entra como literal nas consultas de todas as entidades
			// (S_T_A_M_P_ >= '...'): so aceita o formato AAAA-MM-DD[ HH:MM:SS],
			// digito a digito. Um apostrofo aqui mudaria a consulta.
			cCorteTxt := Left(xCorte + Iif(Len(xCorte) == 10, " 00:00:00", ""), 19)
			lCorteOk  := .T.

			For nY := 1 To 19
				cCh := SubStr(cCorteTxt, nY, 1)
				If nY == 5 .Or. nY == 8
					lCorteOk := lCorteOk .And. cCh == "-"
				ElseIf nY == 11
					lCorteOk := lCorteOk .And. cCh == " "
				ElseIf nY == 14 .Or. nY == 17
					lCorteOk := lCorteOk .And. cCh == ":"
				Else
					lCorteOk := lCorteOk .And. IsDigit(cCh)
				EndIf
			Next nY

			If lCorteOk
				cMarca := cCorteTxt
			EndIf
		EndIf
	EndIf

	If !Empty(dCorte)
		cMarca := Left(StrTran(StrTran(FWTimeStamp(6, dCorte, "00:00:00"), "T", " "), "Z", ""), 19)
	EndIf

	If !Empty(cMarca)
		ConOut("[BJPLA] " + cQuem + " carga inicial a partir do corte MV_BJAPI14 (S_T_A_M_P_ >= '" + cMarca + "')")
	ElseIf ValType(xCorte) == "C" .And. !Empty(xCorte)
		ConOut("[BJPLA] " + cQuem + " MV_BJAPI14 = '" + xCorte + "' fora do formato (AAAA-MM-DD ou DD/MM/AAAA) - carga da origem inteira")
	Else
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Carga inicial sem corte (MV_BJAPI14 vazio): origem inteira.", 0, 0, {})
	EndIf

Return cMarca

/*/{Protheus.doc} BJVarreEnt
Varre uma entidade e enfileira os registros que ela devolver, sob o lote
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   aEnt    , array    , Linha do catalogo
@param   cChave  , character, Chave unica a reprocessar
@param   aTotal  , array    , [Referencia] Totalizadores
@param   dDataAte, date     , Data final opcional
@param   aLote   , array    , [Referencia] Lote aberto: {cCodigo, nPeso, nEnfileiradas, nErros}. Codigo vazio abre sob demanda
@param   aCodLotes, array   , [Referencia] Codigos de todos os lotes que a coleta abriu
@param   nMaxLote, numeric  , Mensagens por lote (MV_BJAPI12): cheio, fecha e abre o proximo
@param   cAgora  , character, Instante de corte do lote, UTC, lido por BJVARRE
@param   cMarca  , character, Inicio do intervalo a varrer, UTC, achado por BJVARRE
@param   oProcess, object   , MsNewProcess do monitor, para a regua 2. Nil no agendamento
@param   lEnvDel , logical  , .T. manda o excluido como DELETE. .F. filtra o D_E_L_E_T_ ja na origem
@return  Nil
/*/
Static Function BJVarreEnt(aEnt, cChave, aTotal, dDataAte, aLote, aCodLotes, nMaxLote, cAgora, cMarca, oProcess, lEnvDel)

	Local cId       := aEnt[1]
	Local cColeta   := aEnt[4]
	Local aDados    := {}
	Local cMarcaFim := ""
	Local cSeq      := ""
	Local nX        := 0
	Local nSeg      := Seconds()
	Local bColeta   := Nil
	Local cTrava    := "BJPLA_ENT_" + Upper(AllTrim(cId))
	Local aArea     := GetArea()
	Local nIni      := 0
	Local nFim      := 0
	Local nPasso    := 0
	Local nPassos   := 0
	Local nTamBlk   := 0
	Local lParou    := .F.

	Default lEnvDel := .T.

	// Uma varredura por entidade de cada vez. Se a trava estiver tomada, outro processo esta varrendo esta entidade agora.
	If !LockByName(cTrava, .T., .F.)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Entidade " + cId + " ignorada: trava " + cTrava + ;
			" tomada por outra coleta em andamento. Lote " + aLote[1], 0, 0, {})
		aTotal[4] += 1
		If aScan(aTotal[8], {|n| n == aEnt[8]}) == 0
			aAdd(aTotal[8], aEnt[8])   // classe (lote) com erro: a proxima coleta comeca por ela
		EndIf
		aTotal[6] += cId + ": trava " + cTrava + " tomada por outra coleta" + CRLF
		RestArea(aArea)
		Return Nil
	EndIf

	// Se data final foi informada pelo usuario, usa o fim do dia em UTC.
	// Se nao informada (Job agendado ou varredura padrao), pega ate a hora atual (cAgora),
	// cobrindo tudo entre a ultima importacao e a atual.
	If !Empty(dDataAte)
		cMarcaFim := Left(StrTran(StrTran(FWTimeStamp(6, dDataAte, "23:59:59"), "T", " "), "Z", ""), 19)
	Else
		cMarcaFim := cAgora
	EndIf

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Coletando " + aEnt[2] + " (" + cId + ") - peso " + cValToChar(aLote[2]) + ;
		" - intervalo: " + cMarca + " ate " + cMarcaFim + " - deletados: " + IIf(lEnvDel, "sim", "nao"), 0, 0, {})

	// Enquanto o mapeador le a origem ainda nao se sabe quantos registros vem
	If ValType(oProcess) == "O"
		oProcess:SetRegua2(1)
		oProcess:IncRegua2("Lendo " + aEnt[2] + " na origem...")
	EndIf

	// O mapeador e chamado por macro: cada entidade tem a sua.
	bColeta := &("{|cRef, cChv, cFim, lDel| " + cColeta + "(cRef, cChv, cFim, lDel) }")
	aDados  := Eval(bColeta, cMarca, cChave, cMarcaFim, lEnvDel)

	If ValType(aDados) != "A"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Mapeador " + cColeta + " nao devolveu array. Entidade " + cId + " ignorada.", 0, 0, {})
		aTotal[4] += 1
		If aScan(aTotal[8], {|n| n == aEnt[8]}) == 0
			aAdd(aTotal[8], aEnt[8])   // classe (lote) com erro: a proxima coleta comeca por ela
		EndIf
		aTotal[6] += cId + ": " + cColeta + " nao devolveu array" + CRLF

		UnLockByName(cTrava, .T., .F.)
		RestArea(aArea)
		Return Nil
	EndIf

	aTotal[1] += Len(aDados)

	// A regua 2 nao anda mais de um em um: com dezenas de milhares de registros
	// cada IncRegua2 repinta a tela e ainda monta tres strings. O passo e de no
	// minimo 100 registros e rende no maximo 100 atualizacoes. Como IncRegua2 anda
	// uma casa por chamada, a regua e dimensionada em passos, nao em registros -
	// senao a barra pararia numa fracao do caminho.
	nPasso  := Max(100, Int(Len(aDados) / 100))
	nPassos := Int(Len(aDados) / nPasso)

	If Len(aDados) % nPasso > 0
		nPassos += 1
	EndIf

	If ValType(oProcess) == "O"
		oProcess:SetRegua2(Max(nPassos, 1))
	EndIf

	// Um RecLock solto por registro e um commit por registro. Os registros entram
	// em blocos de MV_BJAPI07 dentro de uma transacao so. O bloco que falhar volta
	// inteiro: o lote fecha com erro e e recoletado, nada fica enviado pela metade.
	nTamBlk := GetMV("MV_BJAPI07")

	If nTamBlk <= 0
		nTamBlk := 500
	EndIf

	For nIni := 1 To Len(aDados) Step nTamBlk

		nFim := Min(nIni + nTamBlk - 1, Len(aDados))

		// O lote abre e troca FORA da transacao: aberto dentro, um bloco que
		// falhasse levaria junto o registro do lote, e as mensagens seguintes
		// apontariam para um lote que nao existe. Por isso o lote troca entre
		// blocos, e pode passar do MV_BJAPI12 em ate um bloco (MV_BJAPI07).
		If Empty(aLote[1])
			aLote[1] := U_BJABRELT(aLote[2])
			aLote[3] := 0
			aLote[4] := 0
			aAdd(aCodLotes, aLote[1])
		EndIf

		Begin Transaction

			For nX := nIni To nFim

				If ValType(oProcess) == "O"
					If oProcess:lEnd
						FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Coleta da entidade " + cId + " interrompida pelo usuario.", 0, 0, {})
						lParou := .T.
						// Sai so do laco interno: o Exit continua dentro da transacao, que
						// fecha logo abaixo gravando o que ja entrou. Sair de um
						// Begin Transaction por Exit, Loop ou Return deixa a transacao aberta.
						Exit
					EndIf
					If nX % nPasso == 0 .Or. nX == Len(aDados)
						oProcess:IncRegua2("Registro: " + cValToChar(nX) + " de " + cValToChar(Len(aDados)) + ". " + ;
							Transform(Round(nX * 100 / Len(aDados), 2), "@E 999.99") + "%")
					EndIf
				EndIf

				// Registro que chega excluido sem nunca ter tido POST foi incluido e
				// excluido entre duas coletas. A coleta le o estado atual, entao so veria
				// o DELETE; a inclusao entra antes na fila, com os dados que a linha
				// excluida ainda guarda, e a plataforma recebe os dois eventos na ordem.
				If aDados[nX][3] == "DELETE" .And. !U_BJTEVE("S", cId, aDados[nX][1], "POST")
					cSeq := U_BJENFILA("S", cId, aDados[nX][1], "POST", BJJsonInc(aDados[nX][2]), aLote[1])   // saida

					If Empty(cSeq)
						aTotal[4] += 1
						If aScan(aTotal[8], {|n| n == aEnt[8]}) == 0
							aAdd(aTotal[8], aEnt[8])   // classe (lote) com erro: a proxima coleta comeca por ela
						EndIf
						aLote[4]  += 1
						aTotal[6] += cId + ": inclusao da chave " + cValToChar(aDados[nX][1]) + " nao entrou na fila" + CRLF
					Else
						aTotal[1] += 1
						aTotal[2] += 1
						aLote[3]  += 1
					EndIf
				EndIf

				// aDados[nX] = {cChaveRegistro, oJsonPayload, cVerbo}
				cSeq := U_BJENFILA("S", cId, aDados[nX][1], aDados[nX][3], aDados[nX][2]:ToJson(), aLote[1])   // saida

				If Empty(cSeq)
					aTotal[4] += 1
					If aScan(aTotal[8], {|n| n == aEnt[8]}) == 0
						aAdd(aTotal[8], aEnt[8])   // classe (lote) com erro: a proxima coleta comeca por ela
					EndIf
					aLote[4]  += 1
					aTotal[6] += cId + ": chave " + cValToChar(aDados[nX][1]) + " nao entrou na fila" + CRLF
				Else
					aTotal[2] += 1
					aLote[3]  += 1
				EndIf

			Next nX

		End Transaction

		// Lote cheio: fecha, libera para o envio, e o proximo bloco abre outro
		// com o mesmo peso.
		If aLote[3] >= nMaxLote
			BJFechaCol(aLote)
			aLote[1] := ""
			BJLibera()
		EndIf

		If lParou
			Exit
		EndIf

	Next nIni

	aTotal[3] += 1

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Concluido " + cId + " em " + cValToChar(Round(Seconds() - nSeg, 2)) + "s - " + ;
		cValToChar(Len(aDados)) + " registros enfileirados", 0, 0, {})

	UnLockByName(cTrava, .T., .F.)

	RestArea(aArea)

Return Nil

/*/{Protheus.doc} BJLibera
Libera o lote que a coleta acabou de fechar: dispara o envio e o retorno em
threads proprias (StartJob) e volta, sem esperar nenhum dos dois.
Gerar, enviar e receber sao independentes (decisao do usuario, 26/09/2026):
"ficou pronto, pode fazer". No teste da carga o Schedule, com um agente so,
deixava o envio "Aguardando execucao" ate ser cancelado enquanto a coleta
rodava - horas sem enviar nada. Com o disparo, o lote fechado comeca a sair
na hora, e o agendamento de cada rotina continua valendo por fora.
Pronto = fechado pela coleta: o envio so pega lote com ZY_DTFIM preenchido
(U_BJDRENA, BJPLA004), entao nunca um lote pela metade.
Cada rotina pega a propria trava. Se ja ha um envio rodando, a thread nova
acha a BJPLA_ENVIO ocupada e termina na hora - e o envio em andamento pega o
lote recem-liberado na proxima volta, pela prioridade. O mesmo com o retorno.
O {empresa, filial} no primeiro parametro e o mesmo que o Schedule passa: as
duas rotinas ja abrem o ambiente a partir dele (U_BJAMBIENTE).
O retorno entra junto porque o orcamento e o ciclo mais critico e, com um
agente so, ficava esperando a coleta do mesmo jeito.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@return  Nil
/*/
Static Function BJLibera()

	Local cEnvio := ""
	Local cRet   := ""

	// So abre thread se nao houver uma rodando: testa a trava (pega e solta na
	// hora). Abrir sempre custava uma thread e um ambiente por lote fechado - na
	// carga, centenas - so para a thread nova achar a trava ocupada e sair. O
	// envio que ja esta rodando pega o lote recem-liberado na proxima volta.
	If LockByName("BJPLA_ENVIO", .T., .F.)
		UnLockByName("BJPLA_ENVIO", .T., .F.)
		StartJob("U_BJDRENA", GetEnvServer(), .F., {cEmpAnt, cFilAnt})
		cEnvio := "envio disparado"
	Else
		cEnvio := "envio ja rodando"
	EndIf

	If LockByName("BJPLA_RETORNO", .T., .F.)
		UnLockByName("BJPLA_RETORNO", .T., .F.)
		StartJob("U_BJRETORNO", GetEnvServer(), .F., {cEmpAnt, cFilAnt})
		cRet := "retorno disparado"
	Else
		cRet := "retorno ja rodando"
	EndIf

	ConOut("[BJPLA] U_BJVARRE lote liberado - " + cEnvio + ", " + cRet)

Return Nil

/*/{Protheus.doc} BJFechaCol
Fecha um lote da coleta: fim e os contadores DELE, nao os da chamada inteira.
O lote fecha "1" - coletado, esperando o envio; quem o marca "2" e o envio,
depois de mandar as mensagens dele. Com erro de enfileiramento fecha "3", e
sem nenhuma mensagem fecha "2": nao ha o que enviar.
A marca d'agua nao e gravada aqui - vai so no ultimo lote, no fim da coleta.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@param   aLote, array, {cCodigo, nPeso, nEnfileiradas, nErros}
@return  Nil
/*/
Static Function BJFechaCol(aLote)

	Local aArea := GetArea()

	dbSelectArea("SZY")
	SZY->(dbSetOrder(1))   // ZY_FILIAL + ZY_CODIGO

	If SZY->(dbSeek(xFilial("SZY") + aLote[1]))

		RecLock("SZY", .F.)

		SZY->ZY_DTFIM   := Date()
		SZY->ZY_HRFIM   := Time()
		SZY->ZY_QTDLIDO := aLote[3] + aLote[4]
		SZY->ZY_QTDENV  := aLote[3]
		SZY->ZY_QTDERR  := aLote[4]

		If aLote[4] > 0
			SZY->ZY_STATUS := "3"   // erro
		ElseIf aLote[3] == 0
			SZY->ZY_STATUS := "2"   // nada a enviar
		Else
			SZY->ZY_STATUS := "1"   // coletado, aguardando envio
		EndIf

		SZY->(MsUnlock())

	EndIf

	RestArea(aArea)

Return Nil

/*/{Protheus.doc} BJJsonInc
JSON da inclusao de um registro que a coleta ja encontrou excluido.
O mapeador monta o payload com os itens da linha excluida marcados "delete";
na inclusao eles entram ativos, como estavam quando o registro foi criado.
@type    Static Function
@author  Ricardo P Sotomayor
@since   22/09/2026
@param   oJson, object, Payload montado pelo mapeador
@return  character, JSON da inclusao
/*/
Static Function BJJsonInc(oJson)

	Local oInc   := JsonObject():New()
	Local aItens := {}
	Local nX     := 0

	// Copia, para nao alterar o payload do DELETE que vai logo depois
	oInc:FromJson(oJson:ToJson())

	If ValType(oInc["ativo"]) == "L"
		oInc["ativo"] := .T.
	EndIf

	aItens := oInc["itens"]

	If ValType(aItens) == "A"
		For nX := 1 To Len(aItens)
			If ValType(aItens[nX]["delete"]) == "L"
				aItens[nX]["delete"] := .F.
			EndIf
		Next nX
	EndIf

Return oInc:ToJson()

// ===========================================================================
// MAPEADORES DE CADASTRO
// ===========================================================================

/*/{Protheus.doc} BJMAPRGD
Regras de desconto - SZ0.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPRGD(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cJanCab := ""
	Local cJanDet := ""
	Local aFaixas := {}
	Local cQryFx  := ""
	Local cAlsFx  := ""
	Local oStmtFx := Nil
	Local oFaixa  := Nil
	Local cCod   := ""
	Local cAlias := ""
	Local cQuery := ""
	Local cVerbo := ""
	Local oStmt  := Nil
	Local oJson  := Nil

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT Z0_FILIAL, Z0_CODIGO, Z0_DESC, Z0_DESCAUT, Z0_PERMAX, Z0_COMISS, Z0_PADRAO, Z0_MSBLQL, SZ0.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SZ0") + " SZ0 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SZ0.Z0_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SZ0.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += "   AND SZ0.Z0_SEQ    = ? "

	If !Empty(cChave)
		cQuery += "   AND SZ0.Z0_CODIGO = ? "
	EndIf

	// Cabecalho e faixa tem S_T_A_M_P_ proprio: mexer numa faixa nao encosta na
	// linha "001". Sem o OR, alterar so uma faixa nao subiria a regra.
	//
	// A janela inteira vale dos dois lados do OR. So o piso no detalhe deixaria
	// entrar faixa alterada DEPOIS do corte, que pertence a janela seguinte.
	If !Empty(cMarca) .And. Empty(cChave)

		cJanCab := "SZ0.S_T_A_M_P_ >= '" + cMarca + "'"
		cJanDet := "SZ0D.S_T_A_M_P_ >= '" + cMarca + "'"

		If !Empty(cMarcaFim)
			cJanCab += " AND SZ0.S_T_A_M_P_ <= '" + cMarcaFim + "'"
			cJanDet += " AND SZ0D.S_T_A_M_P_ <= '" + cMarcaFim + "'"
		EndIf

		cQuery += "   AND ((" + cJanCab + ") "
		cQuery += "        OR EXISTS (SELECT 1 "
		cQuery += "                     FROM " + RetSQLName("SZ0") + " SZ0D "
		cQuery += "                    WHERE SZ0D.Z0_FILIAL = SZ0.Z0_FILIAL "
		cQuery += "                      AND SZ0D.Z0_CODIGO = SZ0.Z0_CODIGO "
		cQuery += "                      AND " + cJanDet + ")) "

	EndIf

	cQuery += " ORDER BY SZ0.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SZ0"))
	oStmt:SetString(3, "001")

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por Z0_CODIGO, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(4, PadR(cCod, TamSX3("Z0_CODIGO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]                  := (cAlias)->Z0_FILIAL + "-" + (cAlias)->Z0_CODIGO
		oJson["codigoErp"]              := AllTrim((cAlias)->Z0_CODIGO)
		oJson["descricao"]              := AllTrim((cAlias)->Z0_DESC)
		oJson["percDescontoAutorizado"] := (cAlias)->Z0_DESCAUT
		oJson["percDescontoMaximo"]     := (cAlias)->Z0_PERMAX
		oJson["percComissao"]           := (cAlias)->Z0_COMISS
		oJson["padrao"]                 := (AllTrim((cAlias)->Z0_PADRAO) == "1")
		oJson["ativo"]                  := !(AllTrim(cValToChar((cAlias)->Z0_MSBLQL)) == "1")
		// Faixas da regra, lidas dentro do laco da propria regra. Os nomes levam o
		// sufixo Fx porque o cursor de fora (cAlias/cQuery/oStmt) continua aberto e
		// ainda vai avancar.
		aFaixas := {}

		cQryFx := "SELECT Z0_SEQ, Z0_PERCDE, Z0_PERCATE, Z0_BASE, SZ0.D_E_L_E_T_ AS FAIXA_DELETADA "
		cQryFx += "  FROM " + RetSQLName("SZ0") + " SZ0 "
		cQryFx += " WHERE ? = ' ' "
		cQryFx += "   AND SZ0.Z0_FILIAL  = ? "

		// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
		// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
		// filtro vale em qualquer coleta: linha excluida nem sai da origem.
		If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
			cQryFx += "   AND SZ0.D_E_L_E_T_ = ' ' "
		EndIf

		cQryFx += "   AND SZ0.Z0_CODIGO  = ? "
		cQryFx += " ORDER BY SZ0.R_E_C_N_O_ "

		oStmtFx := FWExecStatement():New(ChangeQuery(cQryFx))
		oStmtFx:SetString(1, " ")
		oStmtFx:SetString(2, FWxFilial("SZ0"))
		oStmtFx:SetString(3, AllTrim((cAlias)->Z0_CODIGO))

		cAlsFx := oStmtFx:OpenAlias()

		While (cAlsFx)->(!Eof())

			oFaixa := JsonObject():New()
			oFaixa["sequencia"]        := Val((cAlsFx)->Z0_SEQ)
			oFaixa["percInicial"]      := (cAlsFx)->Z0_PERCDE
			oFaixa["percFinal"]        := (cAlsFx)->Z0_PERCATE
			oFaixa["percBaseComissao"] := (cAlsFx)->Z0_BASE
			oFaixa["delete"]           := !Empty((cAlsFx)->FAIXA_DELETADA)

			aAdd(aFaixas, oFaixa)

			(cAlsFx)->(dbSkip())
		End

		(cAlsFx)->(dbCloseArea())
		oStmtFx:Destroy()

		oJson["faixas"]                 := aFaixas

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPCAT
Categorias - SZ1 (tipo de produto, as raizes) e SBM (grupo de produtos, as filhas).
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPCAT(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet   := {}
	Local cCod   := ""
	Local cAlias := ""
	Local cQuery := ""
	Local cVerbo := ""
	Local oStmt  := Nil
	Local oJson  := Nil

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// ----- SZ1: as raizes, que sobem primeiro porque a API exige a pai antes
	cQuery := "SELECT Z1_FILIAL, Z1_TIPO, Z1_DESCRIC, SZ1.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SZ1") + " SZ1 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SZ1.Z1_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SZ1.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SZ1.Z1_TIPO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SZ1.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SZ1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SZ1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SZ1"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por Z1_TIPO, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("Z1_TIPO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]               := (cAlias)->Z1_FILIAL + "-" + (cAlias)->Z1_TIPO
		oJson["codigoErp"]           := AllTrim((cAlias)->Z1_TIPO)
		oJson["descricao"]           := AllTrim((cAlias)->Z1_DESCRIC)
		oJson["categoriaPaiChave"]   := Nil
		oJson["regraDescontoChave"]  := Nil
		oJson["ativo"]               := .T.

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	// ----- SBM: as filhas, apontando para a raiz em Z1_TIPO
	DbSelectArea("SBM")
	cQuery := "SELECT BM_FILIAL, BM_GRUPO, BM_DESC, BM_YTIPO, "

	If SBM->(FieldPos("BM_MSBLQL")) > 0
		cQuery += " BM_MSBLQL, "
	Else
		cQuery += " '2' as BM_MSBLQL, "
	EndIf
	cQuery += " SBM.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SBM") + " SBM "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SBM.BM_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SBM.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SBM.BM_GRUPO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SBM.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SBM.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SBM.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SBM"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por BM_GRUPO, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("BM_GRUPO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]               := (cAlias)->BM_FILIAL + "-" + (cAlias)->BM_GRUPO
		oJson["codigoErp"]           := AllTrim((cAlias)->BM_GRUPO)
		oJson["descricao"]           := AllTrim((cAlias)->BM_DESC)
		oJson["regraDescontoChave"]  := Nil

		// Grupo sem tipo sobe como raiz. E dado inconsistente no cadastro, mas
		// mandar categoriaPaiCodigo apontando para vazio faria a API recusar o
		// registro inteiro.
		If Empty((cAlias)->BM_YTIPO)
			oJson["categoriaPaiChave"]  := Nil
		Else
			oJson["categoriaPaiChave"]  := FWxFilial("SZ1") + "-" + AllTrim((cAlias)->BM_YTIPO)
		EndIf

		oJson["ativo"] := !(AllTrim(cValToChar((cAlias)->BM_MSBLQL)) == "1")

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPCND
Condicoes de pagamento - SE4.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPCND(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lAcres  := .F.
	Local lMinimo := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// % Acres.Fin. e Lim.Inferior (valor minimo de venda): decisao de
	// 2026-11-19. So entram na query quando o dicionario tem o campo - mesmo
	// criterio de BM_MSBLQL/A3_COMIS, que abrem a area antes de checar.
	DbSelectArea("SE4")
	lAcres  := SE4->(FieldPos("E4_ACRSFIN")) > 0
	lMinimo := SE4->(FieldPos("E4_INFER"))   > 0

	cQuery := "SELECT E4_FILIAL, E4_CODIGO, E4_DESCRI, E4_FORMA, E4_MSBLQL, "
	cQuery += IIf(lAcres,  "E4_ACRSFIN, ", "NULL AS E4_ACRSFIN, ")
	cQuery += IIf(lMinimo, "E4_INFER, ",   "NULL AS E4_INFER, ")
	cQuery += "SE4.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SE4") + " SE4 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SE4.E4_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SE4.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SE4.E4_CODIGO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SE4.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SE4.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SE4.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SE4"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por E4_CODIGO, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("E4_CODIGO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]     := (cAlias)->E4_FILIAL + "-" + (cAlias)->E4_CODIGO
		oJson["codigoErp"] := AllTrim((cAlias)->E4_CODIGO)
		oJson["descricao"] := AllTrim((cAlias)->E4_DESCRI)
		oJson["ativo"]     := !(AllTrim(cValToChar((cAlias)->E4_MSBLQL)) == "1")

		If Empty((cAlias)->E4_FORMA)
			oJson["forma"] := Nil
		Else
			oJson["forma"] := AllTrim((cAlias)->E4_FORMA)
		EndIf

		If lAcres .And. (cAlias)->E4_ACRSFIN <> 0
			oJson["acrescimoFinanceiro"] := (cAlias)->E4_ACRSFIN
		Else
			oJson["acrescimoFinanceiro"] := Nil
		EndIf

		If lMinimo .And. (cAlias)->E4_INFER <> 0
			oJson["valorMinimo"] := (cAlias)->E4_INFER
		Else
			oJson["valorMinimo"] := Nil
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPTES
Tipos de entrada e saida - SF4 (Central de Notas, 10/12/2026).
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPTES(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lFinal  := .F.
	Local lBloq   := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Campos que variam de dicionario entram so quando existem - mesmo
	// criterio do BJMAPCND.
	DbSelectArea("SF4")
	lFinal := SF4->(FieldPos("F4_FINALID")) > 0
	lBloq  := SF4->(FieldPos("F4_MSBLQL"))  > 0

	cQuery := "SELECT F4_FILIAL, F4_CODIGO, F4_TIPO, F4_TEXTO, F4_CF, F4_ICM, F4_IPI, "
	cQuery += "       F4_CREDICM, F4_CREDIPI, F4_DUPLIC, F4_ESTOQUE, F4_PODER3, "

	If lFinal
		cQuery += "F4_FINALID, "
	Else
		cQuery += "' ' AS F4_FINALID, "
	EndIf

	If lBloq
		cQuery += "F4_MSBLQL, "
	Else
		cQuery += "' ' AS F4_MSBLQL, "
	EndIf

	cQuery += "SF4.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SF4") + " SF4 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SF4.F4_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SF4.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SF4.F4_CODIGO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SF4.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SF4.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SF4.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SF4"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("F4_CODIGO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Mapeamento SF4 -> /integracao/tes
		oJson := JsonObject():New()
		oJson["chave"]           := (cAlias)->F4_FILIAL + "-" + (cAlias)->F4_CODIGO       // F4_FILIAL-F4_CODIGO
		oJson["codigoErp"]       := AllTrim((cAlias)->F4_CODIGO)                          // F4_CODIGO
		oJson["tipo"]            := AllTrim((cAlias)->F4_TIPO)                            // F4_TIPO: E/S
		oJson["descricao"]       := AllTrim((cAlias)->F4_TEXTO)                           // F4_TEXTO
		oJson["calculaIcms"]     := AllTrim((cAlias)->F4_ICM) == "S"                      // F4_ICM
		oJson["calculaIpi"]      := AllTrim((cAlias)->F4_IPI) == "S"                      // F4_IPI
		oJson["creditaIcms"]     := AllTrim((cAlias)->F4_CREDICM) == "S"                  // F4_CREDICM
		oJson["creditaIpi"]      := AllTrim((cAlias)->F4_CREDIPI) == "S"                  // F4_CREDIPI
		oJson["geraDuplicata"]   := AllTrim((cAlias)->F4_DUPLIC) == "S"                   // F4_DUPLIC
		oJson["atualizaEstoque"] := AllTrim((cAlias)->F4_ESTOQUE) == "S"                  // F4_ESTOQUE
		oJson["ativo"]           := !(AllTrim(cValToChar((cAlias)->F4_MSBLQL)) == "1")    // F4_MSBLQL

		If Empty((cAlias)->F4_CF)
			oJson["cfop"] := Nil
		Else
			oJson["cfop"] := AllTrim((cAlias)->F4_CF)                                     // F4_CF
		EndIf

		If Empty((cAlias)->F4_FINALID)
			oJson["finalidade"] := Nil
		Else
			oJson["finalidade"] := AllTrim((cAlias)->F4_FINALID)                          // F4_FINALID
		EndIf

		// F4_PODER3: R remessa, D devolucao, N nao controla. Vazio vai nulo -
		// a API recusaria um valor fora dos tres.
		If AllTrim((cAlias)->F4_PODER3) $ "R|D|N" .And. !Empty((cAlias)->F4_PODER3)
			oJson["poderTerceiros"] := AllTrim((cAlias)->F4_PODER3)
		Else
			oJson["poderTerceiros"] := Nil
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPTRA
Transportadoras - SA4 (tela Entregas, 15/12/2026).
O fornecedor (SA2) e as notas sao ligados na plataforma, pelo CNPJ: a SA4 nao
guarda o codigo do fornecedor. O prazo de entrega e so da plataforma.
@type    User Function
@author  Ricardo P Sotomayor
@since   15/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@param   cMarcaFim, character, Fim do periodo, quando informado
@param   lEnvDel, logical, Envia tambem os excluidos
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPTRA(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local cFone   := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lContat := .F.
	Local lDDD    := .F.
	Local lBloq   := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	DbSelectArea("SA4")
	lContat := SA4->(FieldPos("A4_CONTATO")) > 0
	lDDD    := SA4->(FieldPos("A4_DDD"))     > 0
	lBloq   := SA4->(FieldPos("A4_MSBLQL"))  > 0

	cQuery := "SELECT A4_FILIAL, A4_COD, A4_NOME, A4_NREDUZ, A4_CGC, A4_INSEST, "
	cQuery += "       A4_END, A4_BAIRRO, A4_MUN, A4_EST, A4_CEP, A4_TEL, A4_EMAIL, "

	If lContat
		cQuery += "A4_CONTATO, "
	Else
		cQuery += "' ' AS A4_CONTATO, "
	EndIf

	If lDDD
		cQuery += "A4_DDD, "
	Else
		cQuery += "' ' AS A4_DDD, "
	EndIf

	If lBloq
		cQuery += "A4_MSBLQL, "
	Else
		cQuery += "' ' AS A4_MSBLQL, "
	EndIf

	cQuery += "SA4.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SA4") + " SA4 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA4.A4_FILIAL = ? "

	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA4.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SA4.A4_COD = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA4.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA4.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA4.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA4"))

	If !Empty(cChave)
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("A4_COD")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Sem telefone, o DDD sozinho nao serve para nada
		cFone := AllTrim((cAlias)->A4_TEL)
		If !Empty(cFone) .And. !Empty((cAlias)->A4_DDD)
			cFone := AllTrim((cAlias)->A4_DDD) + " " + cFone
		EndIf

		// Mapeamento SA4 -> /integracao/transportadoras (texto vazio vai como veio: a API grava nulo)
		oJson := JsonObject():New()
		oJson["chave"]             := (cAlias)->A4_FILIAL + "-" + (cAlias)->A4_COD        // A4_FILIAL-A4_COD
		oJson["codigoErp"]         := AllTrim((cAlias)->A4_COD)                           // A4_COD
		oJson["nome"]              := AllTrim((cAlias)->A4_NOME)                          // A4_NOME
		oJson["nomeFantasia"]      := AllTrim((cAlias)->A4_NREDUZ)                        // A4_NREDUZ
		oJson["cnpjCpf"]           := AllTrim((cAlias)->A4_CGC)                           // A4_CGC: liga com a SA2 e com as notas
		oJson["inscricaoEstadual"] := AllTrim((cAlias)->A4_INSEST)                        // A4_INSEST
		oJson["contato"]           := AllTrim((cAlias)->A4_CONTATO)                       // A4_CONTATO
		oJson["email"]             := AllTrim((cAlias)->A4_EMAIL)                         // A4_EMAIL
		oJson["telefone"]          := cFone                                               // A4_DDD + A4_TEL
		oJson["endereco"]          := AllTrim((cAlias)->A4_END)                           // A4_END
		oJson["bairro"]            := AllTrim((cAlias)->A4_BAIRRO)                        // A4_BAIRRO
		oJson["municipio"]         := AllTrim((cAlias)->A4_MUN)                           // A4_MUN
		oJson["uf"]                := AllTrim((cAlias)->A4_EST)                           // A4_EST
		oJson["cep"]               := AllTrim((cAlias)->A4_CEP)                           // A4_CEP
		oJson["ativo"]             := !(AllTrim(cValToChar((cAlias)->A4_MSBLQL)) == "1")  // A4_MSBLQL

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPNAT
Naturezas financeiras - SED (Central de Notas, 10/12/2026).
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPNAT(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lCond   := .F.
	Local lBloq   := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	DbSelectArea("SED")
	lCond := SED->(FieldPos("ED_COND"))   > 0
	lBloq := SED->(FieldPos("ED_MSBLQL")) > 0

	cQuery := "SELECT ED_FILIAL, ED_CODIGO, ED_DESCRIC, "

	If lCond
		cQuery += "ED_COND, "
	Else
		cQuery += "' ' AS ED_COND, "
	EndIf

	If lBloq
		cQuery += "ED_MSBLQL, "
	Else
		cQuery += "' ' AS ED_MSBLQL, "
	EndIf

	cQuery += "SED.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SED") + " SED "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SED.ED_FILIAL = ? "

	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SED.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SED.ED_CODIGO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SED.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SED.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SED.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SED"))

	If !Empty(cChave)
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("ED_CODIGO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Mapeamento SED -> /integracao/naturezas
		oJson := JsonObject():New()
		oJson["chave"]     := (cAlias)->ED_FILIAL + "-" + (cAlias)->ED_CODIGO        // ED_FILIAL-ED_CODIGO
		oJson["codigoErp"] := AllTrim((cAlias)->ED_CODIGO)                           // ED_CODIGO
		oJson["descricao"] := AllTrim((cAlias)->ED_DESCRIC)                          // ED_DESCRIC
		oJson["ativo"]     := !(AllTrim(cValToChar((cAlias)->ED_MSBLQL)) == "1")     // ED_MSBLQL

		// ED_COND: R receita, D despesa. Outro valor vai nulo.
		If AllTrim((cAlias)->ED_COND) $ "R|D" .And. !Empty((cAlias)->ED_COND)
			oJson["tipo"] := AllTrim((cAlias)->ED_COND)
		Else
			oJson["tipo"] := Nil
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPCCU
Centros de custo - CTT (Central de Notas, 10/12/2026).
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPCCU(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lClasse := .F.
	Local lBloq   := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	DbSelectArea("CTT")
	lClasse := CTT->(FieldPos("CTT_CLASSE")) > 0
	lBloq   := CTT->(FieldPos("CTT_BLOQ"))   > 0

	cQuery := "SELECT CTT_FILIAL, CTT_CUSTO, CTT_DESC01, "

	If lClasse
		cQuery += "CTT_CLASSE, "
	Else
		cQuery += "' ' AS CTT_CLASSE, "
	EndIf

	If lBloq
		cQuery += "CTT_BLOQ, "
	Else
		cQuery += "' ' AS CTT_BLOQ, "
	EndIf

	cQuery += "CTT.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("CTT") + " CTT "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND CTT.CTT_FILIAL = ? "

	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND CTT.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND CTT.CTT_CUSTO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND CTT.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND CTT.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY CTT.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("CTT"))

	If !Empty(cChave)
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("CTT_CUSTO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Mapeamento CTT -> /integracao/centros-custo
		oJson := JsonObject():New()
		oJson["chave"]     := (cAlias)->CTT_FILIAL + "-" + (cAlias)->CTT_CUSTO       // CTT_FILIAL-CTT_CUSTO
		oJson["codigoErp"] := AllTrim((cAlias)->CTT_CUSTO)                           // CTT_CUSTO
		oJson["descricao"] := AllTrim((cAlias)->CTT_DESC01)                          // CTT_DESC01
		oJson["ativo"]     := !(AllTrim(cValToChar((cAlias)->CTT_BLOQ)) == "1")      // CTT_BLOQ

		// CTT_CLASSE: 1 sintetico, 2 analitico. Outro valor vai nulo.
		If AllTrim((cAlias)->CTT_CLASSE) $ "1|2" .And. !Empty((cAlias)->CTT_CLASSE)
			oJson["classe"] := AllTrim((cAlias)->CTT_CLASSE)
		Else
			oJson["classe"] := Nil
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPARM
Armazens - NNR.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPARM(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet   := {}
	Local cCod   := ""
	Local cAlias := ""
	Local cQuery := ""
	Local cVerbo := ""
	Local oStmt  := Nil
	Local oJson  := Nil
	Local aArmaz := {}

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Armazens de revenda (MV_BJAPI16, ex.: "01,02,07"). Troca de parametro nao mexe no
	// S_T_A_M_P_ da NNR: depois de mudar, reenviar os armazens (Gerar > Cadastros).
	If !Empty(AllTrim(GetMV("MV_BJAPI16")))
		aArmaz := StrTokArr2(AllTrim(GetMV("MV_BJAPI16")), ",", .F.)
	EndIf

	cQuery := "SELECT NNR_FILIAL, NNR_CODIGO, NNR_DESCRI, NNR_MSBLQL, NNR.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("NNR") + " NNR "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND NNR.NNR_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND NNR.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND NNR.NNR_CODIGO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND NNR.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND NNR.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY NNR.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("NNR"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por NNR_CODIGO, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("NNR_CODIGO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]     := (cAlias)->NNR_FILIAL + "-" + (cAlias)->NNR_CODIGO
		oJson["codigoErp"] := AllTrim((cAlias)->NNR_CODIGO)
		oJson["descricao"] := AllTrim((cAlias)->NNR_DESCRI)
		oJson["ativo"]     := !(AllTrim(cValToChar((cAlias)->NNR_MSBLQL)) == "1")
		// So o estoque dos armazens de revenda conta na plataforma (decisao de 29/09/2026).
		// Parametro vazio: todos sao de revenda, como na coleta do estoque (BJMAPEST).
		oJson["revenda"]   := Empty(aArmaz) .Or. AScan(aArmaz, {|x| AllTrim(x) == AllTrim((cAlias)->NNR_CODIGO)}) > 0

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPPRD
Produtos - SB1.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPPRD(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet   := {}
	Local cCod   := ""
	Local cAlias := ""
	Local cQuery := ""
	Local cVerbo := ""
	Local oStmt  := Nil
	Local oJson  := Nil
	Local lQE    := SB1->(FieldPos("B1_QE"))      > 0
	Local lPrv   := SB1->(FieldPos("B1_PRV1"))    > 0
	Local lGtin  := SB1->(FieldPos("B1_CODGTIN")) > 0
	Local lPeso  := SB1->(FieldPos("B1_PESO"))    > 0
	Local lPesBr := SB1->(FieldPos("B1_PESBRU"))  > 0
	Local lProc  := SB1->(FieldPos("B1_PROC"))    > 0 .And. SB1->(FieldPos("B1_LOJPROC")) > 0
	Local lXFor  := SB1->(FieldPos("B1_XFOR"))    > 0
	Local lXDesF := SB1->(FieldPos("B1_XDESFOR")) > 0
	Local lXTec  := SB1->(FieldPos("B1_XTEC"))    > 0
	Local lXDesc := SB1->(FieldPos("B1_XDESC"))   > 0
	Local lXCod  := SB1->(FieldPos("B1_XCOD"))    > 0
	Local lXXDes := SB1->(FieldPos("B1_XXDESC"))  > 0
	Local lXAll  := SB1->(FieldPos("B1_XALLIA"))  > 0
	Local lSegUm := SB1->(FieldPos("B1_SEGUM"))   > 0 .And. SB1->(FieldPos("B1_CONV")) > 0 .And. SB1->(FieldPos("B1_TIPCONV")) > 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT B1_FILIAL, B1_COD, B1_DESC, B1_UM, B1_GRUPO, B1_TPRCG, B1_LOCPAD, B1_POSIPI, B1_CODBAR, B1_MSBLQL, SB1.D_E_L_E_T_ AS DELETADO "

	If lQE
		cQuery += ", B1_QE "
	EndIf
	If lPrv
		cQuery += ", B1_PRV1 "
	EndIf
	If lGtin
		cQuery += ", B1_CODGTIN "
	EndIf
	If lPeso
		cQuery += ", B1_PESO "
	EndIf
	If lPesBr
		cQuery += ", B1_PESBRU "
	EndIf
	If lProc
		cQuery += ", B1_PROC, B1_LOJPROC "
	EndIf
	If lXFor
		cQuery += ", B1_XFOR "
	EndIf
	If lXDesF
		cQuery += ", B1_XDESFOR "
	EndIf
	If lXTec
		cQuery += ", B1_XTEC "
	EndIf
	If lXDesc
		cQuery += ", B1_XDESC "
	EndIf
	If lXCod
		cQuery += ", B1_XCOD "
	EndIf
	If lXXDes
		cQuery += ", B1_XXDESC "
	EndIf
	If lXAll
		cQuery += ", B1_XALLIA "
	EndIf
	// 2a unidade e conversao (Central de Notas, 10/12/2026): a quantidade do
	// XML e convertida quando a amarracao (A5_UMNFE = 2) diz que o fornecedor
	// fatura na 2a unidade.
	If lSegUm
		cQuery += ", B1_SEGUM, B1_CONV, B1_TIPCONV "
	EndIf

	cQuery += "  FROM " + RetSQLName("SB1") + " SB1 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SB1.B1_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SB1.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SB1.B1_COD = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SB1.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SB1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SB1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SB1"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por B1_COD, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("B1_COD")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oJson := JsonObject():New()
		oJson["chave"]               := (cAlias)->B1_FILIAL + "-" + (cAlias)->B1_COD
		oJson["codigoErp"]           := AllTrim((cAlias)->B1_COD)
		oJson["descricao"]           := AllTrim((cAlias)->B1_DESC)
		If Empty((cAlias)->B1_LOCPAD)
			oJson["armazemChave"] := Nil
		Else
			oJson["armazemChave"] := FWxFilial("NNR") + "-" + (cAlias)->B1_LOCPAD
		EndIf
		oJson["regraDescontoChave"]  := Nil
		oJson["ativo"]               := !(AllTrim(cValToChar((cAlias)->B1_MSBLQL)) == "1")

		If Empty((cAlias)->B1_UM)
			oJson["unidade"] := Nil
		Else
			oJson["unidade"] := AllTrim((cAlias)->B1_UM)
		EndIf

		If Empty((cAlias)->B1_POSIPI)
			oJson["ncm"] := Nil
		Else
			oJson["ncm"] := AllTrim((cAlias)->B1_POSIPI)
		EndIf

		// B1_SEGUM, B1_CONV, B1_TIPCONV -> segundaUnidade, fatorConversao,
		// tipoConversao. Sem 2a unidade, os tres vao nulos: fator sozinho nao
		// converte nada. B1_TIPCONV fora de M/D tambem vai nulo (a API recusa).
		If lSegUm .And. !Empty((cAlias)->B1_SEGUM)
			oJson["segundaUnidade"] := AllTrim((cAlias)->B1_SEGUM)
			oJson["fatorConversao"] := (cAlias)->B1_CONV
			If AllTrim((cAlias)->B1_TIPCONV) $ "M|D" .And. !Empty((cAlias)->B1_TIPCONV)
				oJson["tipoConversao"] := AllTrim((cAlias)->B1_TIPCONV)
			Else
				oJson["tipoConversao"] := Nil
			EndIf
		Else
			oJson["segundaUnidade"] := Nil
			oJson["fatorConversao"] := Nil
			oJson["tipoConversao"]  := Nil
		EndIf

		// Tipo e a categoria raiz; grupo e a subcategoria. Produto sem tipo sobe
		// so com a subcategoria - mandar categoriaCodigo vazio faria a API procurar
		// um cadastro de codigo vazio e recusar o registro.
		If Empty((cAlias)->B1_TPRCG)
			oJson["categoriaChave"]  := Nil
		Else
			oJson["categoriaChave"]  := FWxFilial("SZ1") + "-" + AllTrim((cAlias)->B1_TPRCG)
		EndIf

		If Empty((cAlias)->B1_GRUPO)
			oJson["subCategoriaChave"]  := Nil
		Else
			oJson["subCategoriaChave"]  := FWxFilial("SBM") + "-" + AllTrim((cAlias)->B1_GRUPO)
		EndIf

		// Codigo de barras: GTIN quando existir, senao o campo classico
		If lGtin .And. !Empty((cAlias)->B1_CODGTIN)
			oJson["codigoBarras"] := AllTrim((cAlias)->B1_CODGTIN)
		ElseIf Empty((cAlias)->B1_CODBAR)
			oJson["codigoBarras"] := Nil
		Else
			oJson["codigoBarras"] := AllTrim((cAlias)->B1_CODBAR)
		EndIf

		If lQE
			oJson["qtdEmbalagem"] := (cAlias)->B1_QE
		EndIf
		If lPeso
			oJson["peso"] := (cAlias)->B1_PESO
		EndIf
		// Zero nao apaga o peso bruto que a plataforma calculou do CT-e e ainda
		// vai mandar para ca (BJLePeso, BJPLA004 - 16/12/2026).
		If lPesBr
			oJson["pesoBruto"] := (cAlias)->B1_PESBRU
		EndIf
		If lPrv
			oJson["ultimoPreco"] := (cAlias)->B1_PRV1
		EndIf

		If lProc .And. !Empty((cAlias)->B1_PROC)
			oJson["fabricanteChave"] := FWxFilial("SA2") + "-" + AllTrim((cAlias)->B1_PROC) + "-" + AllTrim((cAlias)->B1_LOJPROC)
		Else
			oJson["fabricanteChave"] := Nil
		EndIf

		If lXFor .And. !Empty((cAlias)->B1_XFOR)
			oJson["codigoFabricante"] := AllTrim((cAlias)->B1_XFOR)
		Else
			oJson["codigoFabricante"] := Nil
		EndIf

		If lXDesF .And. !Empty((cAlias)->B1_XDESFOR)
			oJson["descricaoFabricante"] := AllTrim((cAlias)->B1_XDESFOR)
		Else
			oJson["descricaoFabricante"] := Nil
		EndIf

		// Codigo e descricao no fabricante e marcacao Allia (pedido do usuario,
		// 14/10/2026). O codigoFabricante acima e o B1_XFOR (do fornecedor);
		// estes sao os do fabricante de fato. Vazio vai Nil para limpar.
		If lXCod .And. !Empty((cAlias)->B1_XCOD)
			oJson["codigoNoFabricante"] := AllTrim((cAlias)->B1_XCOD) // SB1.B1_XCOD -> produto.codigoNoFabricante
		Else
			oJson["codigoNoFabricante"] := Nil
		EndIf

		If lXXDes .And. !Empty((cAlias)->B1_XXDESC)
			oJson["descricaoNoFabricante"] := AllTrim((cAlias)->B1_XXDESC) // SB1.B1_XXDESC -> produto.descricaoNoFabricante
		Else
			oJson["descricaoNoFabricante"] := Nil
		EndIf

		// B1_XALLIA e combo 1=Sim;2=Nao (usuario, 14/10/2026): vai como logico.
		// Outro valor ou vazio vai Nil (nao informado), nunca vira "Nao".
		If lXAll .And. AllTrim((cAlias)->B1_XALLIA) == "1"
			oJson["produtoAllia"] := .T. // SB1.B1_XALLIA "1" -> produto.produtoAllia true
		ElseIf lXAll .And. AllTrim((cAlias)->B1_XALLIA) == "2"
			oJson["produtoAllia"] := .F. // SB1.B1_XALLIA "2" -> produto.produtoAllia false
		Else
			oJson["produtoAllia"] := Nil
		EndIf

		// Regra de desconto do produto (decisao do usuario, 13/10/2026): preenchida
		// no B1_XDESC, vale a do produto; vazia, vale a do item da tabela de preco
		// (DA1_XDESC). Por isso o vazio vai como Nil: limpa a regra do produto na
		// plataforma, e o orcamento volta a usar a da tabela. Mesma chave do DA1.
		If lXDesc .And. !Empty((cAlias)->B1_XDESC)
			oJson["regraDescontoChave"] := FWxFilial("SZ0") + "-" + AllTrim((cAlias)->B1_XDESC) // SB1.B1_XDESC -> produto.regraDesconto
		Else
			oJson["regraDescontoChave"] := Nil
		EndIf

		If lXTec .And. !Empty((cAlias)->B1_XTEC)
			oJson["dadosTecnicos"] := AllTrim((cAlias)->B1_XTEC)
		Else
			oJson["dadosTecnicos"] := Nil
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPVND
Vendedores - SA3.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo unico a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPVND(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aSuper  := {}
	Local cChvSup := ""
	Local cCod    := ""
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local cTel    := ""
	Local lBloq   := .F.
	Local lComis  := SA3->(FieldPos("A3_COMIS"))   > 0
	Local lSuper  := SA3->(FieldPos("A3_SUPER"))   > 0
	Local lGeren  := SA3->(FieldPos("A3_GEREN"))   > 0
	Local lCel    := SA3->(FieldPos("A3_CEL"))     > 0
	Local aGerent := {}
	Local aSuperv := {}
	Local lEhGer  := .F.
	Local lEhSup  := .F.
	Local cSupOri := ""

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT A3_FILIAL, A3_COD, A3_NOME, A3_NREDUZ, A3_EMAIL, A3_TEL, A3_DDDTEL, A3_MSBLQL, SA3.D_E_L_E_T_ AS DELETADO "

	If lComis
		cQuery += ", A3_COMIS "
	EndIf
	If lSuper
		cQuery += ", A3_SUPER "
	EndIf
	If lGeren
		cQuery += ", A3_GEREN "
	EndIf
	If lCel
		cQuery += ", A3_CEL "
	EndIf

	cQuery += "  FROM " + RetSQLName("SA3") + " SA3 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA3.A3_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA3.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SA3.A3_COD = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA3.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA3.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA3.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA3"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial; o filtro e por A3_COD, sem
		// prefixo. Sai so o primeiro segmento - codigo com hifen atravessa inteiro.
		cCod := AllTrim(cChave)

		If At("-", cCod) > 0
			cCod := SubStr(cCod, At("-", cCod) + 1)
		EndIf

		oStmt:SetString(3, PadR(cCod, TamSX3("A3_COD")[1]))
	EndIf

	// Quem e gerente e quem e supervisor sai do proprio cadastro: gerente e o
	// codigo que aparece em algum A3_GEREN, supervisor o que aparece em algum
	// A3_SUPER, e o resto e vendedor. Duas consultas curtas, antes da principal,
	// porque o papel de uma linha depende do que as outras apontam.
	aGerent := BJCodsRef("A3_GEREN", lGeren)
	aSuperv := BJCodsRef("A3_SUPER", lSuper)

	// A SA3 fica posicionavel por codigo: o superior de um vendedor e outro
	// vendedor, e cada linha confere se ele existe antes de mandar a referencia.
	dbSelectArea("SA3")
	SA3->(dbSetOrder(1))

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Celular tem precedencia sobre o fixo: e o numero que o comercial usa
		If lCel .And. !Empty((cAlias)->A3_CEL)
			cTel := AllTrim((cAlias)->A3_CEL)
		Else
			cTel := AllTrim((cAlias)->A3_DDDTEL) + AllTrim((cAlias)->A3_TEL)
		EndIf

		lBloq := (AllTrim(cValToChar((cAlias)->A3_MSBLQL)) == "1")

		oJson := JsonObject():New()
		oJson["chave"]          := (cAlias)->A3_FILIAL + "-" + (cAlias)->A3_COD
		oJson["codigoErp"]      := AllTrim((cAlias)->A3_COD)
		oJson["nome"]           := AllTrim((cAlias)->A3_NOME)
		oJson["dataNascimento"] := Nil
		oJson["ativo"]          := !lBloq
		oJson["desligado"]      := lBloq

		If Empty((cAlias)->A3_NREDUZ)
			oJson["nomeReduzido"] := Nil
		Else
			oJson["nomeReduzido"] := AllTrim((cAlias)->A3_NREDUZ)
		EndIf

		If Empty((cAlias)->A3_EMAIL)
			oJson["email"] := Nil
		Else
			oJson["email"] := AllTrim((cAlias)->A3_EMAIL)
		EndIf

		If Empty(cTel)
			oJson["telefone"] := Nil
		Else
			oJson["telefone"] := cTel
		EndIf

		If lComis
			oJson["percComissao"] := (cAlias)->A3_COMIS
		EndIf

		// O papel decide a quem a linha responde: gerente nao responde a ninguem,
		// supervisor responde ao gerente dele (A3_GEREN) e vendedor ao supervisor
		// dele (A3_SUPER). A plataforma guarda um superior so, e trata gerente e
		// supervisor como o mesmo papel - superior.
		lEhGer  := aScan(aGerent, {|c| c == AllTrim((cAlias)->A3_COD)}) > 0
		lEhSup  := !lEhGer .And. aScan(aSuperv, {|c| c == AllTrim((cAlias)->A3_COD)}) > 0
		cSupOri := ""

		If lEhGer
			cSupOri := ""
		ElseIf lEhSup .And. lGeren
			cSupOri := (cAlias)->A3_GEREN
		ElseIf !lEhSup .And. lSuper
			cSupOri := (cAlias)->A3_SUPER
		EndIf

		cChvSup := ""
		oJson["supervisorChave"] := Nil

		// Autorreferencia (o campo aponta para o proprio codigo) acontece no
		// cadastro e nao quer dizer nada: mandar assim exigiria que a linha ja
		// existisse na plataforma para poder ser criada.
		If !Empty(cSupOri) .And. !(AllTrim(cSupOri) == AllTrim((cAlias)->A3_COD))

			If SA3->(dbSeek(xFilial("SA3") + PadR(cSupOri, TamSX3("A3_COD")[1]))) .And. !SA3->(Deleted())
				cChvSup := FWxFilial("SA3") + "-" + cSupOri
				oJson["supervisorChave"] := cChvSup
			Else
				FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Vendedor " + AllTrim((cAlias)->A3_COD) + ;
					" responde ao codigo " + AllTrim(cSupOri) + ", que nao existe (ou esta excluido) na SA3. Sobe sem superior.", 0, 0, {})
			EndIf
		EndIf

		// Gerente e supervisor entram como superior; o resto, como vendedor.
		oJson["supervisor"] := (lEhGer .Or. lEhSup)
		oJson["vendedor"]   := !(lEhGer .Or. lEhSup)

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {oJson["chave"], oJson, cVerbo})
		aAdd(aSuper, cChvSup)

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	aRet := BJOrdSup(aRet, aSuper)

Return aRet

/*/{Protheus.doc} BJCodsRef
Codigos que aparecem num campo de chefia da SA3, sem repetir.
Gerente e supervisor nao sao marcados no cadastro: quem esta em algum
A3_GEREN e gerente, quem esta em algum A3_SUPER e supervisor, e o resto e
vendedor. A consulta e a propria definicao do papel.
@type    Static Function
@author  Ricardo P Sotomayor
@since   22/09/2026
@param   cCampo, character, "A3_GEREN" ou "A3_SUPER"
@param   lTem  , logical  , .F. quando o campo nao existe no dicionario
@return  array, Codigos ja com AllTrim
/*/
Static Function BJCodsRef(cCampo, lTem)

	Local aRet   := {}
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	Default cCampo := ""
	Default lTem   := .F.

	If !lTem
		Return {}
	EndIf

	cQuery := "SELECT DISTINCT " + cCampo + " AS CHEFIA "
	cQuery += "  FROM " + RetSQLName("SA3") + " SA3 "
	cQuery += " WHERE SA3.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SA3.A3_FILIAL  = ? "
	cQuery += "   AND " + cCampo + " <> ? "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, FWxFilial("SA3"))
	oStmt:SetString(2, " ")

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		aAdd(aRet, AllTrim((cAlias)->CHEFIA))
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJOrdSup
Poe os vendedores na ordem em que a API aceita: o supervisor antes de quem
responde a ele.
A SA3 aponta para ela mesma, e a hierarquia tem mais de um nivel (gerente,
supervisor, vendedor), entao nenhuma ordenacao de SQL resolve: ordenar por
A3_SUPER acerta um nivel e erra o seguinte. Aqui cada volta emite quem ja pode
ir - sem supervisor, supervisor fora deste lote (ja esta na plataforma) ou
supervisor ja emitido - ate ninguem mais poder. O que sobrar e ciclo no
cadastro; vai como veio, e a API recusa so esses.
@type    Static Function
@author  Ricardo P Sotomayor
@since   22/09/2026
@param   aRet  , array, {chave, oJson, cVerbo} de cada vendedor
@param   aSuper, array, Chave do supervisor de cada vendedor, na mesma ordem
@return  array, aRet reordenado
/*/
Static Function BJOrdSup(aRet, aSuper)

	Local aOrd   := {}
	Local aFeito := {}
	Local aFalta := {}
	Local aResta := {}
	Local lMudou := .T.
	Local nX     := 0
	Local cSup   := ""

	For nX := 1 To Len(aRet)
		aAdd(aFalta, nX)
	Next nX

	While lMudou .And. Len(aFalta) > 0

		lMudou := .F.
		aResta := {}

		For nX := 1 To Len(aFalta)

			cSup := AllTrim(aSuper[aFalta[nX]])

			If Empty(cSup) .Or. cSup == AllTrim(aRet[aFalta[nX]][1]) .Or. ;
				aScan(aFeito, {|c| c == cSup}) > 0 .Or. ;
				aScan(aRet, {|x| AllTrim(x[1]) == cSup}) == 0

				aAdd(aOrd, aRet[aFalta[nX]])
				aAdd(aFeito, AllTrim(aRet[aFalta[nX]][1]))
				lMudou := .T.

			Else
				aAdd(aResta, aFalta[nX])
			EndIf

		Next nX

		aFalta := aResta

	End

	For nX := 1 To Len(aFalta)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Vendedor " + AllTrim(aRet[aFalta[nX]][1]) + ;
			" esta num ciclo de supervisao na SA3. Enviado assim mesmo.", 0, 0, {})
		aAdd(aOrd, aRet[aFalta[nX]])
	Next nX

Return aOrd

/*/{Protheus.doc} BJMAPCLI
Clientes - SA1.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo + loja a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPCLI(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aParte  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local cCodigo := ""
	Local cCodSA1 := ""
	Local cLojSA1 := ""
	Local nTamLoj := TamSX3("A1_LOJA")[1]
	Local lGeo    := SA1->(FieldPos("A1_XLAT"))    > 0 .And. SA1->(FieldPos("A1_XLNG")) > 0
	Local lLimite := SA1->(FieldPos("A1_LC"))      > 0
	// Contatos do cliente (A1_CTTIP/CTNOM/CTNUM/CTWAT/CTEML 01 a 04): so sobem se o campo existe
	Local lContat := SA1->(FieldPos("A1_CTEML04")) > 0
	Local nCt     := 0
	Local cSfx    := ""
	Local cCtTip  := ""
	Local lVencLC := SA1->(FieldPos("A1_VENCLC"))  > 0
	Local lInscrM := SA1->(FieldPos("A1_INSCRM"))  > 0
	Local lPFisic := SA1->(FieldPos("A1_PFISICA")) > 0
	Local lSite   := SA1->(FieldPos("A1_HPAGE"))   > 0
	Local lUltCom := SA1->(FieldPos("A1_ULTCOM"))  > 0
	Local lPriCom := SA1->(FieldPos("A1_PRICOM"))  > 0
	Local lObs    := SA1->(FieldPos("A1_OBSERV"))  > 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT A1_FILIAL, A1_COD, A1_LOJA, A1_NOME, A1_NREDUZ, A1_PESSOA, A1_CGC, A1_INSCR, A1_CONTRIB, SA1.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       A1_END, A1_COMPLEM, A1_BAIRRO, A1_MUN, A1_EST, A1_CEP, "
	cQuery += "       A1_DDD, A1_TEL, A1_CELULAR, A1_EMAIL, A1_CONTATO, "
	cQuery += "       A1_VEND, A1_TABELA, A1_COND, A1_MSBLQL "

	If lContat
		For nCt := 1 To 4
			cSfx   := StrZero(nCt, 2)
			cQuery += ", A1_CTTIP" + cSfx + ", A1_CTNOM" + cSfx + ", A1_CTNUM" + cSfx + ", A1_CTWAT" + cSfx + ", A1_CTEML" + cSfx + " "
		Next nCt
	EndIf
	If lLimite
		cQuery += ", A1_LC "
	EndIf
	If lVencLC
		cQuery += ", A1_VENCLC "
	EndIf
	If lGeo
		cQuery += ", A1_XLAT, A1_XLNG "
	EndIf
	If lInscrM
		cQuery += ", A1_INSCRM "
	EndIf
	If lPFisic
		cQuery += ", A1_PFISICA "
	EndIf
	If lSite
		cQuery += ", A1_HPAGE "
	EndIf
	If lUltCom
		cQuery += ", A1_ULTCOM "
	EndIf
	If lPriCom
		cQuery += ", A1_PRICOM "
	EndIf
	If lObs
		cQuery += ", A1_OBSERV "
	EndIf

	cQuery += "  FROM " + RetSQLName("SA1") + " SA1 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA1.A1_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA1.D_E_L_E_T_ = ' ' "
	EndIf

	// A chave de integracao e filial-codigo-loja, separados por hifen. A
	// filial e a parte 1 e nao entra no filtro - concatenacao em SQL varia por
	// banco e nao entra na clausula.
	If !Empty(cChave)
		aParte := U_BJCHAVE(cChave, {"A1_FILIAL", "A1_COD", "A1_LOJA"})

		If Len(aParte) == 3
			cCodSA1 := aParte[2]
			cLojSA1 := aParte[3]
		Else
			// Chave informada sem o prefixo: codigo e loja colados, a loja
			// recuperada pelo tamanho fixo do campo no dicionario
			cCodSA1 := PadR(SubStr(AllTrim(cChave), 1, Len(AllTrim(cChave)) - nTamLoj), TamSX3("A1_COD")[1])
			cLojSA1 := PadR(Right(AllTrim(cChave), nTamLoj), nTamLoj)
		EndIf

		cQuery  += "   AND SA1.A1_COD  = ? "
		cQuery  += "   AND SA1.A1_LOJA = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA1.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA1"))

	If !Empty(cChave)
		oStmt:SetString(3, cCodSA1)
		oStmt:SetString(4, cLojSA1)
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cCodigo := (cAlias)->A1_FILIAL + "-" + (cAlias)->A1_COD + "-" + (cAlias)->A1_LOJA

		oJson := JsonObject():New()
		oJson["chave"]                   := cCodigo
		oJson["codigoErp"]               := AllTrim((cAlias)->A1_COD + (cAlias)->A1_LOJA)
		oJson["razaoSocial"]             := AllTrim((cAlias)->A1_NOME)
		oJson["vendedorChave"]           := FWxFilial("SA3") + "-" + (cAlias)->A1_VEND
		If Empty((cAlias)->A1_TABELA)
			oJson["tabelaPrecoChave"] := Nil
		Else
			oJson["tabelaPrecoChave"] := FWxFilial("DA0") + "-" + (cAlias)->A1_TABELA
		EndIf
		If Empty((cAlias)->A1_COND)
			oJson["condicaoPagamentoChave"] := Nil
		Else
			oJson["condicaoPagamentoChave"] := FWxFilial("SE4") + "-" + (cAlias)->A1_COND
		EndIf
		oJson["ativo"]                   := !(AllTrim(cValToChar((cAlias)->A1_MSBLQL)) == "1")

		oJson["nomeFantasia"]      := IIf(Empty((cAlias)->A1_NREDUZ), Nil, AllTrim((cAlias)->A1_NREDUZ))
		oJson["cnpjCpf"]           := IIf(Empty((cAlias)->A1_CGC), Nil, AllTrim((cAlias)->A1_CGC))
		oJson["inscricaoEstadual"] := IIf(Empty((cAlias)->A1_INSCR), Nil, AllTrim((cAlias)->A1_INSCR))
		oJson["endereco"]          := IIf(Empty((cAlias)->A1_END), Nil, AllTrim((cAlias)->A1_END))
		oJson["complemento"]       := IIf(Empty((cAlias)->A1_COMPLEM), Nil, AllTrim((cAlias)->A1_COMPLEM))
		oJson["bairro"]            := IIf(Empty((cAlias)->A1_BAIRRO), Nil, AllTrim((cAlias)->A1_BAIRRO))
		oJson["municipio"]         := IIf(Empty((cAlias)->A1_MUN), Nil, AllTrim((cAlias)->A1_MUN))
		oJson["uf"]                := IIf(Empty((cAlias)->A1_EST), Nil, AllTrim((cAlias)->A1_EST))
		oJson["cep"]               := IIf(Empty((cAlias)->A1_CEP), Nil, AllTrim((cAlias)->A1_CEP))
		oJson["contato"]           := IIf(Empty((cAlias)->A1_CONTATO), Nil, AllTrim((cAlias)->A1_CONTATO))
		oJson["email"]             := IIf(Empty((cAlias)->A1_EMAIL), Nil, AllTrim((cAlias)->A1_EMAIL))
		oJson["celular"]           := IIf(Empty((cAlias)->A1_CELULAR), Nil, AllTrim((cAlias)->A1_CELULAR))

		// O contrato usa o enum tipoPessoa da plataforma, nao a letra do Protheus
		If AllTrim((cAlias)->A1_PESSOA) == "F"
			oJson["tipoPessoa"] := "fisica"
		Else
			oJson["tipoPessoa"] := "juridica"
		EndIf

		// Contribuinte de ICMS: no Protheus "1" = contribuinte
		oJson["contribuinteIcms"] := (AllTrim((cAlias)->A1_CONTRIB) == "1")

		// Telefone: o Protheus separa DDD do numero
		If Empty((cAlias)->A1_TEL)
			oJson["telefone"] := Nil
		Else
			oJson["telefone"] := AllTrim((cAlias)->A1_DDD) + AllTrim((cAlias)->A1_TEL)
		EndIf

		If lInscrM
			oJson["inscricaoMunicipal"] := IIf(Empty((cAlias)->A1_INSCRM), Nil, AllTrim((cAlias)->A1_INSCRM))
		EndIf
		If lPFisic
			oJson["rg"] := IIf(Empty((cAlias)->A1_PFISICA), Nil, AllTrim((cAlias)->A1_PFISICA))
		EndIf
		If lSite
			oJson["site"] := IIf(Empty((cAlias)->A1_HPAGE), Nil, AllTrim((cAlias)->A1_HPAGE))
		EndIf
		If lObs
			oJson["observacao"] := IIf(Empty((cAlias)->A1_OBSERV), Nil, AllTrim((cAlias)->A1_OBSERV))
		EndIf
		If lContat
			For nCt := 1 To 4
				cSfx   := StrZero(nCt, 2)
				// Tipo: 1=Cliente;2=Comprador;3=Financeiro;4=Geral. O contrato usa o texto.
				cCtTip := AllTrim((cAlias)->&("A1_CTTIP" + cSfx))
				Do Case
					Case cCtTip == "1"
						oJson["contato" + cValToChar(nCt) + "Tipo"] := "cliente"
					Case cCtTip == "2"
						oJson["contato" + cValToChar(nCt) + "Tipo"] := "comprador"
					Case cCtTip == "3"
						oJson["contato" + cValToChar(nCt) + "Tipo"] := "financeiro"
					Case cCtTip == "4"
						oJson["contato" + cValToChar(nCt) + "Tipo"] := "geral"
					Otherwise
						oJson["contato" + cValToChar(nCt) + "Tipo"] := Nil
				EndCase
				oJson["contato" + cValToChar(nCt) + "Nome"]     := IIf(Empty((cAlias)->&("A1_CTNOM" + cSfx)), Nil, AllTrim((cAlias)->&("A1_CTNOM" + cSfx)))
				oJson["contato" + cValToChar(nCt) + "Telefone"] := IIf(Empty((cAlias)->&("A1_CTNUM" + cSfx)), Nil, AllTrim((cAlias)->&("A1_CTNUM" + cSfx)))
				// 1=Sim;2=Nao
				oJson["contato" + cValToChar(nCt) + "Whatsapp"] := (AllTrim((cAlias)->&("A1_CTWAT" + cSfx)) == "1")
				oJson["contato" + cValToChar(nCt) + "Email"]    := IIf(Empty((cAlias)->&("A1_CTEML" + cSfx)), Nil, AllTrim((cAlias)->&("A1_CTEML" + cSfx)))
			Next nCt
		EndIf
		If lLimite
			oJson["limiteCredito"] := (cAlias)->A1_LC
		EndIf
		If lVencLC .And. !Empty((cAlias)->A1_VENCLC)
			oJson["vencimentoLimite"] := FWDateTo8601(SToD((cAlias)->A1_VENCLC))
		EndIf
		If lUltCom .And. !Empty((cAlias)->A1_ULTCOM)
			oJson["ultimaCompra"] := FWDateTo8601(SToD((cAlias)->A1_ULTCOM))
		EndIf
		If lPriCom .And. !Empty((cAlias)->A1_PRICOM)
			oJson["primeiraCompra"] := FWDateTo8601(SToD((cAlias)->A1_PRICOM))
		EndIf
		If lGeo
			oJson["latitude"]  := Val(StrTran(AllTrim((cAlias)->A1_XLAT), ",", "."))
			oJson["longitude"] := Val(StrTran(AllTrim((cAlias)->A1_XLNG), ",", "."))
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {cCodigo, oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPFOR
Fornecedores - SA2.
@type    User Function
@author  Ricardo P Sotomayor
@since   08/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPFOR(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aChave  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local cChvAux := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local cCodigo := ""
	Local cCodSA2 := ""
	Local cLojSA2 := ""
	Local nTamLoj := TamSX3("A2_LOJA")[1]
	Local lCelula := SA2->(FieldPos("A2_CEL")) > 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT A2_FILIAL, A2_COD, A2_LOJA, A2_NOME, A2_NREDUZ, A2_CGC, A2_INSCR, SA2.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       A2_INSCRM, A2_TIPO, A2_CONTATO, "
	cQuery += "       A2_END, A2_COMPLEM, A2_BAIRRO, A2_MUN, A2_EST, A2_CEP, "
	cQuery += "       A2_DDD, A2_TEL, A2_EMAIL, A2_MSBLQL "

	If lCelula
		cQuery += ", A2_CEL "
	EndIf

	cQuery += "  FROM " + RetSQLName("SA2") + " SA2 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA2.A2_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA2.D_E_L_E_T_ = ' ' "
	EndIf

	// A chave da API concatena filial, codigo e loja. Para reprocessar um
	// fornecedor, as tres partes sao separadas aqui - concatenacao em SQL varia
	// por banco e nao entra na clausula.
	If !Empty(cChave)
		cChvAux := AllTrim(cChave)
		If At("-", cChvAux) > 0
			cChvAux := SubStr(cChvAux, At("-", cChvAux) + 1)
		EndIf
		aChave := U_BJPARTES(cChvAux)

		If Len(aChave) >= 2
			cCodSA2 := aChave[1]
			cLojSA2 := aChave[2]
		Else
			cCodSA2 := cChvAux
			cLojSA2 := Space(nTamLoj)
		EndIf

		cQuery += "   AND SA2.A2_COD  = ? "
		cQuery += "   AND SA2.A2_LOJA = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA2.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA2.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA2.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA2"))

	If !Empty(cChave)
		oStmt:SetString(3, cCodSA2)
		oStmt:SetString(4, cLojSA2)
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cCodigo := (cAlias)->A2_FILIAL + "-" + (cAlias)->A2_COD + "-" + (cAlias)->A2_LOJA

		oJson := JsonObject():New()
		oJson["chave"]       := cCodigo
		oJson["codigoErp"]      := AllTrim((cAlias)->A2_COD + (cAlias)->A2_LOJA)
		oJson["razaoSocial"] := AllTrim((cAlias)->A2_NOME)
		oJson["ativo"]       := !(AllTrim(cValToChar((cAlias)->A2_MSBLQL)) == "1")

		// A SA2 guarda o tipo em A2_TIPO, nao em A2_PESSOA como a SA1. Dominio
		// conferido nesta base em 08/09/2026: "J" em 1487 fornecedores, "F" em 12,
		// e 2 em branco.
		//
		// O branco nao pode virar juridica por omissao: o contrato nao aceita nulo
		// em tipoPessoa, entao a escolha e definitiva do lado de la, e um CPF
		// rotulado como CNPJ erra a formatacao e a validacao na tela. Nesses casos
		// quem decide e o documento - 11 digitos e CPF, o resto e CNPJ.
		If AllTrim((cAlias)->A2_TIPO) == "F"
			oJson["tipoPessoa"] := "fisica"
		ElseIf !Empty((cAlias)->A2_TIPO)
			oJson["tipoPessoa"] := "juridica"
		ElseIf Len(AllTrim((cAlias)->A2_CGC)) == 11
			oJson["tipoPessoa"] := "fisica"
		Else
			oJson["tipoPessoa"] := "juridica"
		EndIf

		oJson["nomeFantasia"]      := IIf(Empty((cAlias)->A2_NREDUZ), Nil, AllTrim((cAlias)->A2_NREDUZ))
		oJson["cnpjCpf"]           := IIf(Empty((cAlias)->A2_CGC), Nil, AllTrim((cAlias)->A2_CGC))
		oJson["inscricaoEstadual"] := IIf(Empty((cAlias)->A2_INSCR), Nil, AllTrim((cAlias)->A2_INSCR))
		oJson["endereco"]          := IIf(Empty((cAlias)->A2_END), Nil, AllTrim((cAlias)->A2_END))
		oJson["complemento"]       := IIf(Empty((cAlias)->A2_COMPLEM), Nil, AllTrim((cAlias)->A2_COMPLEM))
		oJson["bairro"]            := IIf(Empty((cAlias)->A2_BAIRRO), Nil, AllTrim((cAlias)->A2_BAIRRO))
		oJson["municipio"]         := IIf(Empty((cAlias)->A2_MUN), Nil, AllTrim((cAlias)->A2_MUN))
		oJson["uf"]                := IIf(Empty((cAlias)->A2_EST), Nil, AllTrim((cAlias)->A2_EST))
		oJson["cep"]               := IIf(Empty((cAlias)->A2_CEP), Nil, AllTrim((cAlias)->A2_CEP))
		oJson["email"]             := IIf(Empty((cAlias)->A2_EMAIL), Nil, AllTrim((cAlias)->A2_EMAIL))

		// Telefone: o Protheus separa DDD do numero
		If Empty((cAlias)->A2_TEL)
			oJson["telefone"] := Nil
		Else
			oJson["telefone"] := AllTrim((cAlias)->A2_DDD) + AllTrim((cAlias)->A2_TEL)
		EndIf

		oJson["inscricaoMunicipal"] := IIf(Empty((cAlias)->A2_INSCRM), Nil, AllTrim((cAlias)->A2_INSCRM))
		oJson["contato"]            := IIf(Empty((cAlias)->A2_CONTATO), Nil, AllTrim((cAlias)->A2_CONTATO))

		// A2_CEL e o unico campo deste mapeador ainda nao conferido no SX3 - dai a
		// guarda. O telefone nao depende dele: sai de A2_DDD+A2_TEL, confirmados.
		If lCelula
			oJson["celular"] := IIf(Empty((cAlias)->A2_CEL), Nil, AllTrim((cAlias)->A2_CEL))
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {cCodigo, oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPSA5
Amarracao produto x fornecedor - SA5 (Central de Notas, 10/12/2026). E por
ela que a plataforma troca o codigo do produto no XML (cProd) pelo nosso.
A chave e a X2_UNICO desta base (confirmada pelo usuario em 10/12/2026):
filial, fornecedor, loja, produto, fabricante, loja do fabricante, referencia
de grade e codigo no fornecedor - o mesmo produto pode ter varios codigos.
Linha excluida sobe como POST com ativo = .F., e nao como DELETE: o DELETE
leva a chave na URL, lida do ZZ_CHVORI (60 posicoes), e esta chave pode
passar disso. No POST ela vai inteira no corpo.
Linha sem A5_CODPRF nao serve a Central e nem sai da origem.
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPSA5(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aChave  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cCodigo := ""
	Local cForn   := ""
	Local cLoja   := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lUmNfe  := .F.
	Local lNomPrd := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Campos que variam de dicionario entram so quando existem.
	DbSelectArea("SA5")
	lUmNfe  := SA5->(FieldPos("A5_UMNFE"))  > 0
	lNomPrd := SA5->(FieldPos("A5_NOMPROD")) > 0

	cQuery := "SELECT A5_FILIAL, A5_FORNECE, A5_LOJA, A5_PRODUTO, A5_FABR, A5_FALOJA, A5_REFGRD, A5_CODPRF, "

	If lUmNfe
		cQuery += "A5_UMNFE, "
	Else
		cQuery += "' ' AS A5_UMNFE, "
	EndIf

	If lNomPrd
		cQuery += "A5_NOMPROD, "
	Else
		cQuery += "' ' AS A5_NOMPROD, "
	EndIf

	cQuery += "SA5.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SA5") + " SA5 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA5.A5_FILIAL = ? "
	cQuery += "   AND SA5.A5_CODPRF <> ' ' "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA5.D_E_L_E_T_ = ' ' "
	EndIf

	// Reprocessar uma chave reenvia as amarracoes do fornecedor + loja dela.
	// Produto e codigo do fornecedor podem ter hifen, entao as demais partes
	// nao se separam com seguranca; reenviar o fornecedor inteiro e inocuo
	// (o POST e upsert).
	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 3
			cForn := aChave[2]
			cLoja := aChave[3]
		EndIf

		cQuery += "   AND SA5.A5_FORNECE = ? "
		cQuery += "   AND SA5.A5_LOJA    = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA5.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA5.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA5.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA5"))

	If !Empty(cChave)
		oStmt:SetString(3, PadR(cForn, TamSX3("A5_FORNECE")[1]))
		oStmt:SetString(4, PadR(cLoja, TamSX3("A5_LOJA")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cCodigo := U_BJCHVSA5((cAlias)->A5_FILIAL, (cAlias)->A5_FORNECE, (cAlias)->A5_LOJA, (cAlias)->A5_PRODUTO, ;
			(cAlias)->A5_FABR, (cAlias)->A5_FALOJA, (cAlias)->A5_REFGRD, (cAlias)->A5_CODPRF)

		// Mapeamento SA5 -> /integracao/produtos-fornecedor
		oJson := JsonObject():New()
		oJson["chave"]            := cCodigo                                                          // X2_UNICO da SA5
		oJson["fornecedorChave"]  := FWxFilial("SA2") + "-" + (cAlias)->A5_FORNECE + "-" + (cAlias)->A5_LOJA  // chave da SA2
		oJson["produtoChave"]     := FWxFilial("SB1") + "-" + (cAlias)->A5_PRODUTO                    // chave da SB1
		oJson["codigoFornecedor"] := AllTrim((cAlias)->A5_CODPRF)                                     // A5_CODPRF
		oJson["ativo"]            := !((cAlias)->DELETADO == "*")                                     // D_E_L_E_T_

		If Empty((cAlias)->A5_NOMPROD)
			oJson["descricao"] := Nil
		Else
			oJson["descricao"] := AllTrim((cAlias)->A5_NOMPROD)                                       // A5_NOMPROD
		EndIf

		// A5_UMNFE: 1 = 1a unidade, 2 = 2a. Fora disso vai nulo - a API
		// recusaria outro valor.
		If AllTrim((cAlias)->A5_UMNFE) == "1" .Or. AllTrim((cAlias)->A5_UMNFE) == "2"
			oJson["unidadeNfe"] := AllTrim((cAlias)->A5_UMNFE)                                        // A5_UMNFE
		Else
			oJson["unidadeNfe"] := Nil
		EndIf

		aAdd(aRet, {cCodigo, oJson, "POST"})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJCHVSA5
Chave de integracao da SA5 - a X2_UNICO, parte a parte e sem os espacos de
cada campo, para caber no que a fila guarda. Usada na varredura (BJMAPSA5) e
na confirmacao do que a tela gravou (BJAplAmar, BJPLA004): as duas precisam
dar o mesmo texto.
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cFil   , character, A5_FILIAL
@param   cForn  , character, A5_FORNECE
@param   cLoja  , character, A5_LOJA
@param   cProd  , character, A5_PRODUTO
@param   cFabr  , character, A5_FABR
@param   cFaLoja, character, A5_FALOJA
@param   cRefGrd, character, A5_REFGRD
@param   cCodPrf, character, A5_CODPRF
@return  character, Chave de integracao
@example cChave := U_BJCHVSA5(SA5->A5_FILIAL, SA5->A5_FORNECE, SA5->A5_LOJA, SA5->A5_PRODUTO, SA5->A5_FABR, SA5->A5_FALOJA, SA5->A5_REFGRD, SA5->A5_CODPRF)
/*/
User Function BJCHVSA5(cFil, cForn, cLoja, cProd, cFabr, cFaLoja, cRefGrd, cCodPrf)

	Local cRet := ""

	cRet := AllTrim(cFil)    + "-" + ;
	        AllTrim(cForn)   + "-" + ;
	        AllTrim(cLoja)   + "-" + ;
	        AllTrim(cProd)   + "-" + ;
	        AllTrim(cFabr)   + "-" + ;
	        AllTrim(cFaLoja) + "-" + ;
	        AllTrim(cRefGrd) + "-" + ;
	        AllTrim(cCodPrf)

Return cRet

/*/{Protheus.doc} BJMAPSA7
Amarracao produto x cliente - SA7 (Central de Notas, 10/12/2026). Usada na
nota de devolucao, em que o XML traz o codigo do produto no cliente.
Amarracao sem A7_CODCLI nao serve a Central: sai como DELETE.
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPSA7(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aChave  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local cCodigo := ""
	Local cCli    := ""
	Local cLoja   := ""
	Local cProd   := ""
	Local nParte  := 0
	Local oStmt   := Nil
	Local oJson   := Nil
	Local lDesc   := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	DbSelectArea("SA7")
	lDesc := SA7->(FieldPos("A7_DESCCLI")) > 0

	cQuery := "SELECT A7_FILIAL, A7_CLIENTE, A7_LOJA, A7_PRODUTO, A7_CODCLI, "

	If lDesc
		cQuery += "A7_DESCCLI, "
	Else
		cQuery += "' ' AS A7_DESCCLI, "
	EndIf

	cQuery += "SA7.D_E_L_E_T_ AS DELETADO "
	cQuery += "  FROM " + RetSQLName("SA7") + " SA7 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SA7.A7_FILIAL = ? "

	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SA7.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SA7.A7_CODCLI <> ' ' "
	EndIf

	// Chave = filial-cliente-loja-produto; mesmo criterio do BJMAPSA5.
	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 4
			cCli  := aChave[2]
			cLoja := aChave[3]
			cProd := aChave[4]
			For nParte := 5 To Len(aChave)
				cProd += "-" + aChave[nParte]
			Next nParte
		EndIf

		cQuery += "   AND SA7.A7_CLIENTE = ? "
		cQuery += "   AND SA7.A7_LOJA    = ? "
		cQuery += "   AND SA7.A7_PRODUTO = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SA7.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SA7.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SA7.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SA7"))

	If !Empty(cChave)
		oStmt:SetString(3, PadR(cCli, TamSX3("A7_CLIENTE")[1]))
		oStmt:SetString(4, PadR(cLoja, TamSX3("A7_LOJA")[1]))
		oStmt:SetString(5, PadR(cProd, TamSX3("A7_PRODUTO")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cCodigo := (cAlias)->A7_FILIAL + "-" + (cAlias)->A7_CLIENTE + "-" + (cAlias)->A7_LOJA + "-" + (cAlias)->A7_PRODUTO

		// Mapeamento SA7 -> /integracao/produtos-cliente
		oJson := JsonObject():New()
		oJson["chave"]         := cCodigo                                                          // A7_FILIAL-A7_CLIENTE-A7_LOJA-A7_PRODUTO
		oJson["clienteChave"]  := FWxFilial("SA1") + "-" + (cAlias)->A7_CLIENTE + "-" + (cAlias)->A7_LOJA  // chave da SA1
		oJson["produtoChave"]  := FWxFilial("SB1") + "-" + (cAlias)->A7_PRODUTO                    // chave da SB1
		oJson["codigoCliente"] := AllTrim((cAlias)->A7_CODCLI)                                     // A7_CODCLI
		oJson["ativo"]         := .T.

		If Empty((cAlias)->A7_DESCCLI)
			oJson["descricao"] := Nil
		Else
			oJson["descricao"] := AllTrim((cAlias)->A7_DESCCLI)                                    // A7_DESCCLI
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*" .Or. Empty((cAlias)->A7_CODCLI)
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {cCodigo, oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPSC7
Pedidos de compra - SC7 (Central de Notas, 10/12/2026). A SC7 guarda
cabecalho e item na mesma linha: aqui as linhas sao agrupadas por C7_NUM e
sobem como um pedido com os itens. O cabecalho sai da primeira linha ativa.
Item excluido vai com delete no proprio item; pedido sem nenhuma linha ativa
vira DELETE.
@type    User Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar (filial-numero)
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPSC7(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aItens  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cChvPed := ""
	Local cChvAnt := ""
	Local cNumero := ""
	Local nAtivos := 0
	Local oStmt   := Nil
	Local oJson   := Nil
	Local oItem   := Nil
	Local lCabec  := .F.
	Local lCc     := .F.
	Local lEncer  := .F.
	Local lConApr := .F.
	Local lObs    := .F.

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Campos que variam de dicionario entram so quando existem.
	DbSelectArea("SC7")
	lCc     := SC7->(FieldPos("C7_CC"))      > 0
	lEncer  := SC7->(FieldPos("C7_ENCER"))   > 0
	lConApr := SC7->(FieldPos("C7_CONAPRO")) > 0
	lObs    := SC7->(FieldPos("C7_OBS"))     > 0

	cQuery := "SELECT C7_FILIAL, C7_NUM, C7_ITEM, C7_SEQUEN, C7_ITEMGRD, C7_FORNECE, C7_LOJA, C7_COND, C7_EMISSAO, "
	cQuery += "       C7_PRODUTO, C7_LOCAL, C7_QUANT, C7_QUJE, C7_PRECO, C7_TOTAL, C7_DATPRF, "
	cQuery += "       C7_RESIDUO, SC7.D_E_L_E_T_ AS DELETADO "

	If lCc
		cQuery += ", C7_CC "
	EndIf
	If lEncer
		cQuery += ", C7_ENCER "
	EndIf
	If lConApr
		cQuery += ", C7_CONAPRO "
	EndIf
	If lObs
		cQuery += ", C7_OBS "
	EndIf

	cQuery += "  FROM " + RetSQLName("SC7") + " SC7 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SC7.C7_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SC7.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SC7.C7_NUM = ? "
	ElseIf !Empty(cMarca)
		// Qualquer linha alterada traz o pedido inteiro: o payload vai sempre
		// com todos os itens, nao um pedaco. A marca vale para a linha; o
		// numero e que seleciona o pedido.
		cQuery += "   AND SC7.C7_NUM IN (SELECT ALT.C7_NUM FROM " + RetSQLName("SC7") + " ALT "
		cQuery += "        WHERE ALT.C7_FILIAL = SC7.C7_FILIAL "
		cQuery += "          AND ALT.S_T_A_M_P_ >= '" + cMarca + "' "

		If !Empty(cMarcaFim)
			cQuery += "          AND ALT.S_T_A_M_P_ <= '" + cMarcaFim + "' "
		EndIf

		cQuery += "       ) "
	EndIf

	cQuery += " ORDER BY SC7.C7_NUM, SC7.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SC7"))

	If !Empty(cChave)
		// cChave e a chave de integracao, prefixada pela filial.
		cNumero := AllTrim(cChave)

		If At("-", cNumero) > 0
			cNumero := SubStr(cNumero, At("-", cNumero) + 1)
		EndIf

		oStmt:SetString(3, PadR(cNumero, TamSX3("C7_NUM")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cChvPed := (cAlias)->C7_FILIAL + "-" + (cAlias)->C7_NUM   // C7_FILIAL-C7_NUM

		// Fecha o pedido anterior antes de comecar o proximo.
		If cChvPed != cChvAnt

			If !Empty(cChvAnt)
				BJFechaSC7(@aRet, cChvAnt, oJson, aItens, nAtivos)
			EndIf

			aItens  := {}
			nAtivos := 0
			lCabec  := .F.
			cChvAnt := cChvPed
			oJson   := JsonObject():New()
		EndIf

		// Cabecalho: da primeira linha ativa; sem nenhuma, da primeira que vier.
		If !lCabec .And. ((cAlias)->DELETADO != "*" .Or. Len(aItens) == 0)

			// Mapeamento SC7 -> /integracao/pedidos-compra (cabecalho)
			oJson["chave"]           := cChvPed                                                       // C7_FILIAL-C7_NUM
			oJson["codigoErp"]       := AllTrim((cAlias)->C7_NUM)                                     // C7_NUM
			oJson["numero"]          := AllTrim((cAlias)->C7_NUM)                                     // C7_NUM
			oJson["fornecedorChave"] := FWxFilial("SA2") + "-" + (cAlias)->C7_FORNECE + "-" + (cAlias)->C7_LOJA  // SA2
			oJson["ativo"]           := .T.

			If Empty((cAlias)->C7_COND)
				oJson["condicaoChave"] := Nil
			Else
				oJson["condicaoChave"] := FWxFilial("SE4") + "-" + (cAlias)->C7_COND                   // C7_COND
			EndIf

			If Empty((cAlias)->C7_EMISSAO)
				oJson["dtEmissao"] := Nil
			Else
				oJson["dtEmissao"] := FWDateTo8601(SToD((cAlias)->C7_EMISSAO))                         // C7_EMISSAO
			EndIf

			// C7_CONAPRO: L liberado, B bloqueado na alcada; outro valor (ou sem
			// o campo) = sem controle, nulo.
			oJson["liberado"] := Nil
			If lConApr
				If AllTrim((cAlias)->C7_CONAPRO) == "L"
					oJson["liberado"] := .T.
				ElseIf AllTrim((cAlias)->C7_CONAPRO) == "B"
					oJson["liberado"] := .F.
				EndIf
			EndIf

			oJson["observacao"] := Nil
			If lObs .And. !Empty((cAlias)->C7_OBS)
				oJson["observacao"] := AllTrim((cAlias)->C7_OBS)                                      // C7_OBS
			EndIf

			// A linha excluida so serve de cabecalho ate aparecer uma ativa.
			lCabec := (cAlias)->DELETADO != "*"
		EndIf

		// Mapeamento SC7 -> /integracao/pedidos-compra (item)
		oItem := JsonObject():New()
		// Chave do item: a X2_UNICO da SC7 (confirmada pelo usuario em 10/12/2026)
		oItem["chave"]              := cChvPed + "-" + (cAlias)->C7_ITEM + "-" + (cAlias)->C7_SEQUEN + "-" + (cAlias)->C7_ITEMGRD  // C7_FILIAL-C7_NUM-C7_ITEM-C7_SEQUEN-C7_ITEMGRD
		oItem["item"]               := AllTrim((cAlias)->C7_ITEM)                                     // C7_ITEM
		oItem["produtoChave"]       := FWxFilial("SB1") + "-" + (cAlias)->C7_PRODUTO                  // C7_PRODUTO
		oItem["quantidade"]         := (cAlias)->C7_QUANT                                             // C7_QUANT
		oItem["quantidadeEntregue"] := (cAlias)->C7_QUJE                                              // C7_QUJE
		oItem["precoUnitario"]      := (cAlias)->C7_PRECO                                             // C7_PRECO
		oItem["vlrTotal"]           := (cAlias)->C7_TOTAL                                             // C7_TOTAL
		oItem["residuo"]            := AllTrim((cAlias)->C7_RESIDUO) == "S"                           // C7_RESIDUO
		oItem["ativo"]              := .T.
		oItem["delete"]             := (cAlias)->DELETADO == "*"

		If Empty((cAlias)->C7_LOCAL)
			oItem["armazemChave"] := Nil
		Else
			oItem["armazemChave"] := FWxFilial("NNR") + "-" + (cAlias)->C7_LOCAL                      // C7_LOCAL
		EndIf

		If Empty((cAlias)->C7_DATPRF)
			oItem["dtEntrega"] := Nil
		Else
			oItem["dtEntrega"] := FWDateTo8601(SToD((cAlias)->C7_DATPRF))                             // C7_DATPRF
		EndIf

		oItem["centroCustoChave"] := Nil
		If lCc .And. !Empty((cAlias)->C7_CC)
			oItem["centroCustoChave"] := FWxFilial("CTT") + "-" + (cAlias)->C7_CC                     // C7_CC
		EndIf

		oItem["encerrado"] := .F.
		If lEncer
			oItem["encerrado"] := AllTrim((cAlias)->C7_ENCER) == "E"                                  // C7_ENCER
		EndIf

		If (cAlias)->DELETADO != "*"
			nAtivos += 1
		EndIf

		aAdd(aItens, oItem)

		(cAlias)->(dbSkip())
	End

	If !Empty(cChvAnt)
		BJFechaSC7(@aRet, cChvAnt, oJson, aItens, nAtivos)
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJFechaSC7
Fecha um pedido de compra montado pelo BJMAPSC7: poe os itens no JSON e
decide o verbo - sem nenhuma linha ativa, o pedido foi excluido.
@type    Static Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   aRet   , array    , [Referencia] Retorno do mapeador
@param   cChave , character, Chave do pedido
@param   oJson  , object   , Cabecalho montado
@param   aItens , array    , Itens montados
@param   nAtivos, numeric  , Linhas ativas do pedido
@return  Nil
/*/
Static Function BJFechaSC7(aRet, cChave, oJson, aItens, nAtivos)

	Local cVerbo := "POST"

	If nAtivos == 0
		cVerbo := "DELETE"
	EndIf

	oJson["itens"] := aItens

	aAdd(aRet, {cChave, oJson, cVerbo})

Return Nil

/*/{Protheus.doc} BJMAPTAB
Tabelas de preco - DA0 (cabecalho) e DA1 (itens).
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Codigo de tabela a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPTAB(cMarca, cChave, cMarcaFim, lEnvDel)

	Local cJanCab := ""
	Local cJanDet := ""
	Local aRet    := {}
	Local aItens  := {}
	Local aChave  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cChvTab := ""
	Local cChvAnt := ""
	Local cVrbAnt := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local oItem   := Nil
	Local lRegra  := DA1->(FieldPos("DA1_XDESC")) > 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT DA0_FILIAL, DA0_CODTAB, DA0_DESCRI, DA0_DATDE, DA0_DATATE, DA0_ATIVO, DA0.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       DA1_FILIAL, DA1_ITEM, DA1_CODPRO, DA1_PRCVEN, DA1_ATIVO, DA1.D_E_L_E_T_ AS ITEM_DELETADO "

	If lRegra
		cQuery += ", DA1_XDESC "
	EndIf

	// O JOIN inclui ativos e excluidos, sem filtro de D_E_L_E_T_ nem na carga
	// inicial: o item excluido vai com delete no proprio item, e a plataforma
	// o apaga. Excluir um item que ela nunca recebeu nao faz nada. So "Envia
	// deletados? = Nao" corta o item excluido, e o corte vai no ON: no WHERE
	// ele derrubaria junto a tabela que so tem itens excluidos.
	cQuery += "  FROM " + RetSQLName("DA0") + " DA0 "
	cQuery += "  LEFT JOIN " + RetSQLName("DA1") + " DA1 "
	cQuery += "    ON DA1.DA1_FILIAL = DA0.DA0_FILIAL "
	cQuery += "   AND DA1.DA1_CODTAB = DA0.DA0_CODTAB "
	cQuery += "   AND DA1.R_E_C_N_O_ = (SELECT MAX(DA1X.R_E_C_N_O_) "
	cQuery += "                            FROM " + RetSQLName("DA1") + " DA1X "
	cQuery += "                           WHERE DA1X.DA1_FILIAL = DA1.DA1_FILIAL "
	cQuery += "                             AND DA1X.DA1_CODTAB = DA1.DA1_CODTAB "
	cQuery += "                             AND DA1X.DA1_CODPRO = DA1.DA1_CODPRO "
	cQuery += "                             AND DA1X.DA1_ITEM   = DA1.DA1_ITEM) "

	If !lEnvDel
		cQuery += "   AND DA1.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND DA0.DA0_FILIAL = ? "
	cQuery += "   AND DA0.R_E_C_N_O_ = (SELECT MAX(DA0X.R_E_C_N_O_) "
	cQuery += "                            FROM " + RetSQLName("DA0") + " DA0X "
	cQuery += "                           WHERE DA0X.DA0_FILIAL = DA0.DA0_FILIAL "
	cQuery += "                             AND DA0X.DA0_CODTAB = DA0.DA0_CODTAB) "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND DA0.D_E_L_E_T_ = ' ' "
	EndIf

	If !Empty(cChave)
		// cChave e a chave de integracao: filial-codigo. Filtra pelo codigo, a parte 2.
		cQuery += "   AND DA0.DA0_CODTAB = ? "
	ElseIf !Empty(cMarca)
		// O delta fica no nivel da TABELA, num EXISTS - nao na linha do JOIN.
		// Cabecalho e item tem S_T_A_M_P_ proprio: mexer no preco de um produto
		// toca a DA1 e nao encosta na DA0. E, posto no JOIN, a tabela voltaria com
		// so o item que mudou, e a plataforma apagaria os demais precos.
		// A janela inteira vale dos dois lados do OR: so o piso no detalhe deixaria
		// entrar item alterado DEPOIS do corte, que pertence a janela seguinte.
		cJanCab := "DA0.S_T_A_M_P_ >= '" + cMarca + "'"
		cJanDet := "DA1D.S_T_A_M_P_ >= '" + cMarca + "'"

		If !Empty(cMarcaFim)
			cJanCab += " AND DA0.S_T_A_M_P_ <= '" + cMarcaFim + "'"
			cJanDet += " AND DA1D.S_T_A_M_P_ <= '" + cMarcaFim + "'"
		EndIf

		cQuery += "   AND ((" + cJanCab + ") "
		cQuery += "        OR EXISTS (SELECT 1 "
		cQuery += "                     FROM " + RetSQLName("DA1") + " DA1D "
		cQuery += "                    WHERE DA1D.DA1_FILIAL = DA0.DA0_FILIAL "
		cQuery += "                      AND DA1D.DA1_CODTAB = DA0.DA0_CODTAB "
		cQuery += "                      AND " + cJanDet + ")) "
	EndIf

	cQuery += " ORDER BY DA0.R_E_C_N_O_, DA1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("DA0"))

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 2
			oStmt:SetString(3, PadR(aChave[2], TamSX3("DA0_CODTAB")[1]))
		Else
			oStmt:SetString(3, PadR(cChave, TamSX3("DA0_CODTAB")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cChvTab := (cAlias)->DA0_FILIAL + "-" + (cAlias)->DA0_CODTAB

		If !(cChvTab == cChvAnt)

			If !Empty(cChvAnt)
				oJson["itens"] := aItens
				aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
			EndIf

			aItens := {}
			oJson  := JsonObject():New()

			oJson["chave"]     := cChvTab
			oJson["codigoErp"] := AllTrim((cAlias)->DA0_CODTAB)
			oJson["descricao"] := AllTrim((cAlias)->DA0_DESCRI)
			oJson["ativo"]     := (AllTrim((cAlias)->DA0_ATIVO) == "1")

			oJson["dtInicio"] := Nil
			oJson["dtFim"]    := Nil
			If !Empty((cAlias)->DA0_DATDE)
				oJson["dtInicio"] := FWDateTo8601(SToD((cAlias)->DA0_DATDE))
			EndIf
			If !Empty((cAlias)->DA0_DATATE)
				oJson["dtFim"] := FWDateTo8601(SToD((cAlias)->DA0_DATATE))
			EndIf

			cChvAnt := cChvTab
			cVrbAnt := "POST"
			If (cAlias)->DELETADO == "*"
				cVrbAnt := "DELETE"
			EndIf
		EndIf

		If !Empty((cAlias)->DA1_CODPRO)

			oItem := JsonObject():New()

			// Chave do item: a chave unica da DA1 (X2_UNICO) - filial, tabela,
			// produto e item. O mesmo produto pode aparecer em mais de um item.
			// Item nao tem codigoErp: so e visto dentro da tabela de preco.
			oItem["chave"]         := (cAlias)->DA1_FILIAL + "-" + ;
			                          (cAlias)->DA0_CODTAB + "-" + ;
			                          (cAlias)->DA1_CODPRO + "-" + ;
			                          (cAlias)->DA1_ITEM
			oItem["produtoChave"]  := FWxFilial("SB1") + "-" + (cAlias)->DA1_CODPRO
			oItem["preco"]         := (cAlias)->DA1_PRCVEN
			oItem["ativo"]         := (AllTrim((cAlias)->DA1_ATIVO) == "1")
			oItem["delete"]        := !Empty((cAlias)->ITEM_DELETADO)

			If lRegra .And. !Empty((cAlias)->DA1_XDESC)
				oItem["regraDescontoChave"] := FWxFilial("SZ0") + "-" + AllTrim((cAlias)->DA1_XDESC)
			Else
				oItem["regraDescontoChave"]  := Nil
			EndIf

			aAdd(aItens, oItem)
		EndIf

		(cAlias)->(dbSkip())
	End

	If !Empty(cChvAnt)
		oJson["itens"] := aItens
		aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPEST
Saldo em estoque - SB2.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave "produto/armazem" a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPEST(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local aParte  := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cVerbo  := ""
	Local oStmt   := Nil
	Local oJson   := Nil
	Local cChvReg := ""
	Local cProd   := ""
	Local cLocal  := ""
	Local cDataEnv := FWTimeStamp(6, Date(), Time())
	Local lCusto  := SB2->(FieldPos("B2_CM1"))    > 0
	Local lUltCom := SB2->(FieldPos("B2_DTUCOM")) > 0
	Local cArmazens := ""
	Local aArmaz  := {}
	Local cInArm  := ""
	Local cArm    := ""
	Local lArmOk  := .F.
	Local nX      := 0
	Local nY      := 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT SB2.B2_FILIAL, SB2.B2_COD, SB2.B2_LOCAL, SB2.B2_QATU, SB2.B2_RESERVA, "
	cQuery += "       SB1.B1_FILIAL AS FILPROD, NNR.NNR_FILIAL AS FILARM, SB2.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       SB2.R_E_C_N_O_ AS RECSB2 "

	If lCusto
		cQuery += ", B2_CM1 "
	EndIf
	If lUltCom
		cQuery += ", B2_DTUCOM "
	EndIf

	cQuery += "  FROM " + RetSQLName("SB2") + " SB2 "
	cQuery += " INNER JOIN " + RetSQLName("SB1") + " SB1 "
	cQuery += "    ON SB1.B1_FILIAL = ? "
	cQuery += "   AND SB1.B1_COD = SB2.B2_COD "
	cQuery += "   AND SB1.D_E_L_E_T_ = ' ' "
	cQuery += " INNER JOIN " + RetSQLName("NNR") + " NNR "
	cQuery += "    ON NNR.NNR_FILIAL = ? "
	cQuery += "   AND NNR.NNR_CODIGO = SB2.B2_LOCAL "
	cQuery += "   AND NNR.D_E_L_E_T_ = ' ' "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SB2.B2_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SB2.D_E_L_E_T_ = ' ' "
	EndIf

	// So os armazens de REVENDA (MV_BJAPI16, ex.: "01,02,07") - decisao do
	// usuario em 26/09/2026. Vazio, todos. Cada codigo passa por validacao
	// (so letras e numeros) antes de entrar no IN, porque vai como literal.
	cArmazens := AllTrim(GetMV("MV_BJAPI16"))

	If !Empty(cArmazens)
		aArmaz := StrTokArr2(cArmazens, ",", .F.)
		cInArm := ""

		For nX := 1 To Len(aArmaz)
			cArm := AllTrim(aArmaz[nX])
			lArmOk := !Empty(cArm)

			For nY := 1 To Len(cArm)
				If !(IsDigit(SubStr(cArm, nY, 1)) .Or. IsAlpha(SubStr(cArm, nY, 1)))
					lArmOk := .F.
				EndIf
			Next nY

			If lArmOk
				cInArm += Iif(Empty(cInArm), "", ", ") + "'" + PadR(cArm, TamSX3("B2_LOCAL")[1]) + "'"
			Else
				FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "MV_BJAPI16: armazem '" + cArm + "' ignorado (so letras e numeros).", 0, 0, {})
			EndIf
		Next nX

		If Empty(cInArm)
			ConOut("[BJPLA] BJMAPEST - MV_BJAPI16 = '" + cArmazens + "' sem nenhum armazem valido - estoque nao coletado")
			Return {}
		EndIf

		cQuery += "   AND SB2.B2_LOCAL IN (" + cInArm + ") "
	EndIf

	If !Empty(cChave)
		// cChave e a chave de integracao do estoque: a chave unica da SB2
		// (X2_UNICO), filial-produto-armazem, separados por hifen. A filial e a
		// parte 1 e nao entra no filtro, que e por B2_COD e B2_LOCAL.
		aParte := U_BJCHAVE(cChave, {"B2_FILIAL", "B2_COD", "B2_LOCAL"})

		If Len(aParte) == 3
			cProd  := aParte[2]
			cLocal := aParte[3]
		Else
			// Chave informada sem o prefixo de filial: produto-armazem
			aParte := U_BJPARTES(AllTrim(cChave))

			If Len(aParte) == 2
				cProd  := PadR(aParte[1], TamSX3("B2_COD")[1])
				cLocal := PadR(aParte[2], TamSX3("B2_LOCAL")[1])
			EndIf
		EndIf

		If Empty(cProd) .Or. Empty(cLocal)
			FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Chave " + cChave + " nao tem produto e armazem. Nada a coletar.", 0, 0, {})
			Return {}
		EndIf

		cQuery += "   AND SB2.B2_COD   = ? "
		cQuery += "   AND SB2.B2_LOCAL = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SB2.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SB2.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SB2.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, FWxFilial("SB1"))
	oStmt:SetString(2, FWxFilial("NNR"))
	oStmt:SetString(3, " ")
	oStmt:SetString(4, FWxFilial("SB2"))

	If !Empty(cChave)
		oStmt:SetString(5, cProd)
		oStmt:SetString(6, cLocal)
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cChvReg := (cAlias)->B2_FILIAL + "-" + (cAlias)->B2_COD + "-" + (cAlias)->B2_LOCAL

		oJson := JsonObject():New()
		oJson["chave"]         := cChvReg
		oJson["codigoErp"]     := AllTrim((cAlias)->B2_COD)
		oJson["produtoChave"]  := (cAlias)->FILPROD + "-" + (cAlias)->B2_COD
		oJson["armazemChave"]  := (cAlias)->FILARM + "-" + (cAlias)->B2_LOCAL
		oJson["saldo"]         := (cAlias)->B2_QATU
		oJson["dataEnvio"]     := cDataEnv
		oJson["reserva"]       := (cAlias)->B2_RESERVA

		// Disponivel para venda: o SaldoSB2() padrao, o mesmo que o pedido de venda
		// considera (decisao de 29/09/2026). Ele le a SB2 posicionada. Reserva, empenho
		// e pedido mexem na propria SB2, entao a marca d'agua ja pega a mudanca.
		If !((cAlias)->DELETADO == "*")
			SB2->(dbGoTo((cAlias)->RECSB2))
			oJson["disponivel"] := SaldoSB2()
		EndIf

		If lCusto
			oJson["custo"] := (cAlias)->B2_CM1
		EndIf
		If lUltCom .And. !Empty((cAlias)->B2_DTUCOM)
			oJson["ultimaCompra"] := FWDateTo8601(SToD((cAlias)->B2_DTUCOM))
		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {cChvReg, oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

// ===========================================================================
// MAPEADORES TRANSACIONAIS
// ===========================================================================

/*/{Protheus.doc} BJMAPNFS
Notas de saida - SF2 e SD2, na mesma leitura.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPNFS(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aItens   := {}
	Local aChave   := {}
	Local cAlias   := ""
	Local cQuery   := ""
	Local cChvNota := ""
	Local cChvAnt  := ""
	Local cVrbAnt  := ""
	Local oStmt    := Nil
	Local oJson    := Nil
	Local oItem    := Nil
	Local lIpi     := SF2->(FieldPos("F2_VALIPI"))  > 0
	Local lFrete   := SF2->(FieldPos("F2_FRETE"))   > 0
	Local lMens    := SF2->(FieldPos("F2_MENNOTA")) > 0
	Local lComis   := SD2->(FieldPos("D2_COMIS1"))  > 0
	Local lTabela  := SD2->(FieldPos("D2_PRUNIT"))  > 0
	Local lDev     := SD2->(FieldPos("D2_QTDEDEV")) > 0 .And. SD2->(FieldPos("D2_VALDEV")) > 0
	Local lRegra   := SD2->(FieldPos("D2_YDESC"))   > 0
	Local lTipoD2  := SD2->(FieldPos("D2_TIPO"))    > 0
	Local nDevNota := 0
	Local nRecAnt   := 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT SF2.R_E_C_N_O_ AS REC_CAB, F2_FILIAL, F2_DOC, F2_SERIE, F2_EMISSAO, SF2.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       F2_CLIENTE, F2_LOJA, F2_FORMUL, F2_VEND1, F2_COND, F2_DUPL, F2_ESPECIE, F2_TIPO, "
	cQuery += "       F2_VALBRUT, F2_VALMERC, F2_DESCONT, F2_VALICM, F2_CHVNFE, "
	cQuery += "       D2_FILIAL, D2_DOC, D2_SERIE, D2_CLIENTE, D2_LOJA, D2_ITEM, D2_COD, D2_QUANT, D2_PRCVEN, D2_TOTAL, D2_DESCON, "
	cQuery += "       D2_CF, D2_TP, SD2.D_E_L_E_T_ AS ITEM_DELETADO "

	If lIpi
		cQuery += ", F2_VALIPI "
	EndIf
	If lFrete
		cQuery += ", F2_FRETE "
	EndIf
	If lMens
		cQuery += ", F2_MENNOTA "
	EndIf
	If lComis
		cQuery += ", D2_COMIS1 "
	EndIf
	If lTabela
		cQuery += ", D2_PRUNIT "
	EndIf
	If lDev
		cQuery += ", D2_QTDEDEV, D2_VALDEV "
	EndIf
	If lRegra
		cQuery += ", D2_YDESC "
	EndIf

	// O JOIN inclui itens ativos e excluidos; o D_E_L_E_T_ vira delete no JSON.
	//
	// O relacionamento usa os campos da chave unica da SF2 que a SD2 tambem tem:
	// filial, documento, serie, cliente e loja. F2_DOC e F2_SERIE nao
	// identificam a nota sozinhos;
	// sem cliente e loja, duas notas com a mesma numeracao virariam produto
	// cartesiano e cada uma subiria com os itens das duas.
	//
	// D2_TIPO continua no relacionamento quando existe no dicionario, como
	// reforco para normal, devolucao e beneficiamento.
	cQuery += "  FROM " + RetSQLName("SF2") + " SF2 "
	cQuery += "  LEFT JOIN " + RetSQLName("SD2") + " SD2 "
	cQuery += "    ON SD2.D2_FILIAL  = SF2.F2_FILIAL "
	cQuery += "   AND SD2.D2_DOC     = SF2.F2_DOC "
	cQuery += "   AND SD2.D2_SERIE   = SF2.F2_SERIE "
	cQuery += "   AND SD2.D2_CLIENTE = SF2.F2_CLIENTE "
	cQuery += "   AND SD2.D2_LOJA    = SF2.F2_LOJA "

	If lTipoD2
		cQuery += "   AND SD2.D2_TIPO   = SF2.F2_TIPO "
	EndIf

	// Sem filtro de D_E_L_E_T_ nos itens, nem na carga inicial: o item excluido
	// vai com delete no proprio item. Excluir um item que a plataforma nunca
	// recebeu nao faz nada. So "Envia deletados? = Nao" corta o item excluido,
	// e o corte vai no ON: no WHERE ele derrubaria junto a nota inteira que so
	// tem itens excluidos.
	If !lEnvDel
		cQuery += "   AND SD2.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SF2.F2_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SF2.D_E_L_E_T_ = ' ' "
	Else
		// Linha excluida so vira DELETE se a chave nao tiver outra linha ativa.
		// Nota excluida e reemitida com o mesmo numero, cliente e loja deixa duas
		// linhas com a mesma chave; se a excluida voltar a aparecer numa coleta
		// (a S_T_A_M_P_ dela mudou), o DELETE apagaria na plataforma a versao
		// valida. O estado da chave e o da linha ativa, em qualquer ordem de
		// chegada - decisao do usuario em 30/09/2026, ver
		// docs/planos/2026-09-30-ordem-eventos-stamp-integracao.md.
		cQuery += "   AND (SF2.D_E_L_E_T_ = ' ' OR NOT EXISTS (SELECT 1 FROM " + RetSQLName("SF2") + " ATV "
		cQuery += "        WHERE ATV.D_E_L_E_T_ = ' ' AND ATV.F2_FILIAL = SF2.F2_FILIAL AND ATV.F2_DOC = SF2.F2_DOC "
		cQuery += "          AND ATV.F2_SERIE = SF2.F2_SERIE AND ATV.F2_CLIENTE = SF2.F2_CLIENTE AND ATV.F2_LOJA = SF2.F2_LOJA "
		cQuery += "          AND ATV.F2_FORMUL = SF2.F2_FORMUL AND ATV.F2_TIPO = SF2.F2_TIPO)) "
	EndIf

	If !Empty(cChave)
		// cChave e a chave de integracao: filial-documento-serie-cliente-loja-
		// formulario-tipo. Filtra pelo
		// documento, que e a parte 2 e nunca vem vazia. Se houver mais de uma nota
		// com esse numero (series ou clientes diferentes), todas sobem - cada uma
		// com a sua chave, e o POST e upsert.
		cQuery += "   AND SF2.F2_DOC = ? "
	Else
		If !Empty(cMarca)

			// A nota entra se o cabecalho OU algum item mudou na janela. So o
			// cabecalho nao basta: a devolucao de venda grava D2_VALDEV no item da
			// venda e nao encosta na SF2, entao a nota ja enviada nunca voltava e o
			// vlrDev ficava zerado na plataforma (caso da 000118094, em 29/10/2026).
			// O item entra por EXISTS, e nao por OR no JOIN: com OR, a nota em que so
			// um item mudou subiria so com esse item. O JOIN continua trazendo todos
			// os itens, entao o payload vai sempre completo - cabecalho e itens.
			cQuery += "   AND (SF2.S_T_A_M_P_ >= '" + cMarca + "' "

			If !Empty(cMarcaFim)
				cQuery += "   AND SF2.S_T_A_M_P_ <= '" + cMarcaFim + "' "
			EndIf

			cQuery += "     OR EXISTS (SELECT 1 FROM " + RetSQLName("SD2") + " IT "
			cQuery += "         WHERE IT.D2_FILIAL  = SF2.F2_FILIAL "
			cQuery += "           AND IT.D2_DOC     = SF2.F2_DOC "
			cQuery += "           AND IT.D2_SERIE   = SF2.F2_SERIE "
			cQuery += "           AND IT.D2_CLIENTE = SF2.F2_CLIENTE "
			cQuery += "           AND IT.D2_LOJA    = SF2.F2_LOJA "

			If lTipoD2
				cQuery += "           AND IT.D2_TIPO    = SF2.F2_TIPO "
			EndIf

			If !lEnvDel
				cQuery += "           AND IT.D_E_L_E_T_ = ' ' "
			EndIf

			cQuery += "           AND IT.S_T_A_M_P_ >= '" + cMarca + "' "

			If !Empty(cMarcaFim)
				cQuery += "           AND IT.S_T_A_M_P_ <= '" + cMarcaFim + "' "
			EndIf

			cQuery += "     )) "

		EndIf
	EndIf

	cQuery += "   AND F2_SERIE IN ('1','3') "

	// Ordem de geracao fisica: uma inclusao sempre entra na fila antes de uma
	// alteracao/exclusao posterior. O REC_CAB tambem separa duas geracoes que
	// reutilizem a mesma chave logica; os itens ficam na ordem em que nasceram.
	cQuery += " ORDER BY SF2.R_E_C_N_O_, SD2.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SF2"))

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 2
			oStmt:SetString(3, PadR(aChave[2], TamSX3("F2_DOC")[1]))
		Else
			oStmt:SetString(3, PadR(cChave, TamSX3("F2_DOC")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Chave de integracao da nota: a chave unica da SF2 (X2_UNICO), na mesma
		// ordem - filial, documento, serie, cliente, loja, formulario e tipo.
		cChvNota := (cAlias)->F2_FILIAL  + "-" + ;
		            (cAlias)->F2_DOC     + "-" + ;
		            (cAlias)->F2_SERIE   + "-" + ;
		            (cAlias)->F2_CLIENTE + "-" + ;
		            (cAlias)->F2_LOJA    + "-" + ;
		            (cAlias)->F2_FORMUL  + "-" + ;
		            (cAlias)->F2_TIPO

		If (cAlias)->REC_CAB != nRecAnt

			// Fecha a nota anterior antes de comecar a proxima.
			If !Empty(cChvAnt)
				oJson["vlrDevolucao"] := nDevNota
				oJson["itens"]        := aItens
				aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
			EndIf

			aItens   := {}
			nDevNota := 0
			oJson    := JsonObject():New()

			oJson["chave"]          := cChvNota
			oJson["codigoErp"]      := AllTrim((cAlias)->F2_DOC)
			oJson["numero"]         := AllTrim((cAlias)->F2_DOC)
			// O participante muda com o tipo, espelho da nota de entrada: na
			// devolucao de compra (D) o F2_CLIENTE e um fornecedor (SA2). So um dos
			// dois campos vai preenchido; a API le o que o tipo manda e ignora o outro.
			If AllTrim((cAlias)->F2_TIPO) == "D"
				oJson["fornecedorChave"] := FWxFilial("SA2") + "-" + (cAlias)->F2_CLIENTE + "-" + (cAlias)->F2_LOJA
				oJson["clienteChave"]    := Nil
			Else
				oJson["clienteChave"]    := FWxFilial("SA1") + "-" + (cAlias)->F2_CLIENTE + "-" + (cAlias)->F2_LOJA
				oJson["fornecedorChave"] := Nil
			EndIf
			oJson["vendedorChave"]  := FWxFilial("SA3") + "-" + (cAlias)->F2_VEND1
			oJson["condicaoChave"]  := FWxFilial("SE4") + "-" + (cAlias)->F2_COND
			oJson["vlrBruto"]       := (cAlias)->F2_VALBRUT
			oJson["vlrMercadoria"]  := (cAlias)->F2_VALMERC
			oJson["vlrItens"]       := (cAlias)->F2_VALMERC
			oJson["vlrDesconto"]    := (cAlias)->F2_DESCONT
			oJson["vlrIcms"]        := (cAlias)->F2_VALICM
			oJson["comodato"]       := .F.
			oJson["ativo"]          := .T.

			// F2_DUPL decide se a nota e venda nas analises da plataforma: nota
			// de comodato, bonificacao ou transferencia tem condicao de
			// pagamento mas nao gera duplicata. Vai sempre, mesmo vazio - vazio
			// e "nao gerou"; omitido a plataforma trataria como "nao sei".
			oJson["duplicata"]      := AllTrim((cAlias)->F2_DUPL)

			oJson["serie"]         := IIf(Empty((cAlias)->F2_SERIE), Nil, AllTrim((cAlias)->F2_SERIE))
			oJson["especieFiscal"] := IIf(Empty((cAlias)->F2_ESPECIE), Nil, AllTrim((cAlias)->F2_ESPECIE))
			oJson["tipo"]          := IIf(Empty((cAlias)->F2_TIPO), Nil, AllTrim((cAlias)->F2_TIPO))
			oJson["chaveNfe"]      := IIf(Empty((cAlias)->F2_CHVNFE), Nil, AllTrim((cAlias)->F2_CHVNFE))

			oJson["dtEmissao"] := Nil
			If !Empty((cAlias)->F2_EMISSAO)
				oJson["dtEmissao"] := FWDateTo8601(SToD((cAlias)->F2_EMISSAO))
			EndIf

			// dtNfe: a data de autorizacao acompanha a emissao quando a nota ja tem
			// chave
			If Empty((cAlias)->F2_CHVNFE) .Or. Empty((cAlias)->F2_EMISSAO)
				oJson["dtNfe"] := Nil
			Else
				oJson["dtNfe"] := FWDateTo8601(SToD((cAlias)->F2_EMISSAO))
			EndIf

			If lIpi
				oJson["vlrIpi"] := (cAlias)->F2_VALIPI
			Else
				oJson["vlrIpi"] := 0
			EndIf

			If lFrete
				oJson["vlrFrete"] := (cAlias)->F2_FRETE
			Else
				oJson["vlrFrete"] := 0
			EndIf

			If lMens
				oJson["mensagem"] := IIf(Empty((cAlias)->F2_MENNOTA), Nil, AllTrim((cAlias)->F2_MENNOTA))
			EndIf

			cChvAnt := cChvNota
			nRecAnt  := (cAlias)->REC_CAB
			cVrbAnt := "POST"
			If (cAlias)->DELETADO == "*"
				cVrbAnt := "DELETE"
			EndIf
		EndIf

		// Linha sem item e a nota que o LEFT JOIN trouxe sozinha.
		If !Empty((cAlias)->D2_ITEM)

			oItem := JsonObject():New()

			// Chave do item: a chave unica da SD2 (X2_UNICO) - filial, documento,
			// serie, cliente, loja, produto e item. Item nao tem codigoErp: so e
			// visto dentro da nota.
			oItem["chave"]         := (cAlias)->D2_FILIAL  + "-" + ;
			                          (cAlias)->D2_DOC     + "-" + ;
			                          (cAlias)->D2_SERIE   + "-" + ;
			                          (cAlias)->D2_CLIENTE + "-" + ;
			                          (cAlias)->D2_LOJA    + "-" + ;
			                          (cAlias)->D2_COD     + "-" + ;
			                          (cAlias)->D2_ITEM
			oItem["item"]          := Val((cAlias)->D2_ITEM)
			oItem["produtoChave"]  := FWxFilial("SB1") + "-" + (cAlias)->D2_COD
			oItem["quantidade"]    := (cAlias)->D2_QUANT
			oItem["vlrUnitario"]   := (cAlias)->D2_PRCVEN
			oItem["vlrDesconto"]   := (cAlias)->D2_DESCON
			oItem["vlrTotal"]      := (cAlias)->D2_TOTAL
			oItem["comodato"]      := .F.
			oItem["ativo"]         := .T.
			oItem["delete"]        := !Empty((cAlias)->ITEM_DELETADO)

			oItem["cfop"] := IIf(Empty((cAlias)->D2_CF), Nil, AllTrim((cAlias)->D2_CF))
			oItem["tipo"] := IIf(Empty((cAlias)->D2_TP), Nil, AllTrim((cAlias)->D2_TP))

			If lTabela
				oItem["vlrTabela"] := (cAlias)->D2_PRUNIT
			EndIf
			If lComis
				oItem["percComissao"] := (cAlias)->D2_COMIS1
			EndIf
			If lDev
				oItem["quantidadeDev"] := (cAlias)->D2_QTDEDEV
				oItem["vlrDev"]        := (cAlias)->D2_VALDEV

				// O vlrDevolucao do cabecalho e a soma dos itens: e por ele que as
				// apuracoes contam a devolucao. Gravado no fechamento da nota, quando
				// o laco ja passou por todos os itens dela.
				nDevNota += (cAlias)->D2_VALDEV
			EndIf
			If lRegra
				oItem["regraDescontoCodigo"] := IIf(Empty((cAlias)->D2_YDESC), Nil, AllTrim((cAlias)->D2_YDESC))
			EndIf

			// Percentual de desconto derivado do valor: a SD2 grava o valor, o
			// contrato aceita os dois e a plataforma usa o percentual na analise
			If (cAlias)->D2_TOTAL + (cAlias)->D2_DESCON > 0
				oItem["percDesconto"] := Round((cAlias)->D2_DESCON / ((cAlias)->D2_TOTAL + (cAlias)->D2_DESCON) * 100, 4)
			Else
				oItem["percDesconto"] := 0
			EndIf

			aAdd(aItens, oItem)
		EndIf

		(cAlias)->(dbSkip())
	End

	// A ultima nota do laco nao tem quem a feche.
	If !Empty(cChvAnt)
		oJson["vlrDevolucao"] := nDevNota
		oJson["itens"]        := aItens
		aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPPED
Situacao dos pedidos de venda - SC5, SC6, SC9 e SD2.
O pedido da plataforma (C5_ORGPED = "P", gravado pelo BJGeraPed): a
plataforma acha o orcamento pela chave do pedido (C5_FILIAL-C5_NUM, a mesma
que o BJVincula gravou nele) e atualiza a situacao, a quebra e as notas. Plano
docs/planos/2026-09-28-orcamento-situacao-erp.md (repositorio da plataforma).
O pedido digitado no ERP entra la como historico, se a emissao estiver nos
ultimos 12 meses (janela movel) - por isso vao junto cliente, vendedor,
condicao e emissao. Plano docs/planos/2026-09-30-historico-pedidos-erp.md.
Um pedido muda sem mexer na SC5: a liberacao mexe na SC9 e o faturamento na
SC6 (C6_QTDENT) e na SD2. Por isso a janela olha o S_T_A_M_P_ das quatro.
Situacao, na ordem da decisao do usuario (28/09/2026):
   excluido                          -> DELETE (Cancelado la)
   todo item encerrado, algum por residuo (C6_BLQ = "R") -> cancelado
   todo item com C6_QTDENT = C6_QTDVEN -> faturado
   algum item com C6_QTDENT > 0      -> faturado_parcial
   C5_LIBDESC = "2"                  -> bloqueado_desconto
   C9_BLCRED preenchido              -> bloqueado_credito
   C9_BLEST preenchido               -> bloqueado_estoque
   liberado na SC9                   -> liberado
   senao                             -> pendente
@type    User Function
@author  Ricardo P Sotomayor
@since   29/09/2026
@param   cMarca   , character, Marca d'agua UTC
@param   cChave   , character, Chave de integracao a reprocessar (C5_FILIAL-C5_NUM)
@param   cMarcaFim, character, Fim da janela, UTC
@param   lEnvDel  , logical  , .F. nao manda pedido excluido
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPPED(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aChave   := {}
	Local aItens   := {}
	Local aNotas   := {}
	Local cQuery   := ""
	Local cAlias   := ""
	Local cAliasIt := ""
	Local cJanela  := ""
	Local cChvPed  := ""
	Local cSituac  := ""
	Local cDelItem := ""
	Local oStmt    := Nil
	Local oStmtIt  := Nil
	Local oJson    := Nil
	Local oItem    := Nil
	Local oNota    := Nil
	Local oTransp  := Nil
	Local lDelet   := .F.
	Local lTudo    := .F.
	Local lAlgum   := .F.
	Local lResid   := .F.
	Local lCred    := .F.
	Local lEst     := .F.
	Local lLib     := .F.
	Local lLibDesc := SC5->(FieldPos("C5_LIBDESC")) > 0
	// Id do orcamento da plataforma, gravado no pedido pelo BJGeraPed (C5_XIDPLA).
	// E ele que liga o pedido ao orcamento de origem quando o vinculo da chave nao chegou.
	Local lIdPla   := SC5->(FieldPos("C5_XIDPLA")) > 0
	// Historico: pedido digitado no ERP so sobe com emissao nos ultimos 12
	// meses (decisao do usuario, 30/09/2026). O da plataforma sobe sempre.
	Local cCorte   := DtoS(MonthSub(dDataBase, 12))

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Sem o campo de origem nao ha como separar o pedido da plataforma do
	// digitado no ERP - e o da plataforma sobe sem o corte de 12 meses.
	If SC5->(FieldPos("C5_ORGPED")) == 0
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "C5_ORGPED nao existe no dicionario. Pedidos nao coletados.", 0, 0, {})
		Return aRet
	EndIf

	cQuery := "SELECT SC5.C5_FILIAL, SC5.C5_NUM, SC5.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       SC5.C5_CLIENTE, SC5.C5_LOJACLI, SC5.C5_VEND1, SC5.C5_CONDPAG, SC5.C5_EMISSAO, SC5.C5_ORGPED, "
	cQuery += "       SA4.A4_NOME, SA4.A4_CGC "

	If lIdPla
		cQuery += ", SC5.C5_XIDPLA "
	EndIf

	If lLibDesc
		cQuery += ", SC5.C5_LIBDESC "
	EndIf

	cQuery += "  FROM " + RetSqlName("SC5") + " SC5 "
	// Transportadora do pedido, para a plataforma mostrar antes de faturar
	// (13/12/2026). LEFT JOIN: pedido sem C5_TRANSP continua subindo.
	cQuery += "  LEFT JOIN " + RetSqlName("SA4") + " SA4 "
	cQuery += "    ON SA4.A4_FILIAL = '" + FWxFilial("SA4") + "' AND SA4.A4_COD = SC5.C5_TRANSP AND SA4.D_E_L_E_T_ = ' ' "
	cQuery += " WHERE SC5.C5_FILIAL = ? "
	// Plataforma; ou historico dos ultimos 12 meses; ou exclusao, de qualquer
	// data: o historico excluido no ERP sai da plataforma (01/10/2026), e um
	// carregado ha 11 meses e excluido depois ja passou do corte.
	cQuery += "   AND (SC5.C5_ORGPED = 'P' OR SC5.C5_EMISSAO >= '" + cCorte + "' OR SC5.D_E_L_E_T_ = '*') "

	// Carga inicial (sem marca e sem chave): pedido excluido nunca foi visto
	// la. Com "Envia deletados? = Nao" o filtro vale em qualquer coleta.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SC5.D_E_L_E_T_ = ' ' "
	Else
		// Linha excluida so vira DELETE se a chave nao tiver outra linha ativa -
		// mesma regra da nota de saida (BJMAPNFS).
		cQuery += "   AND (SC5.D_E_L_E_T_ = ' ' OR NOT EXISTS (SELECT 1 FROM " + RetSqlName("SC5") + " ATV "
		cQuery += "        WHERE ATV.D_E_L_E_T_ = ' ' AND ATV.C5_FILIAL = SC5.C5_FILIAL AND ATV.C5_NUM = SC5.C5_NUM)) "
	EndIf

	If !Empty(cChave)
		cQuery += "   AND SC5.C5_NUM = ? "
	ElseIf !Empty(cMarca)

		// A janela vale para o cabecalho e para o que muda o pedido por fora
		// dele. As linhas excluidas entram: estornar uma liberacao apaga a SC9.
		// "#" e trocado pelo alias de cada tabela logo abaixo
		cJanela := "#.S_T_A_M_P_ >= '" + cMarca + "'"

		If !Empty(cMarcaFim)
			cJanela += " AND #.S_T_A_M_P_ <= '" + cMarcaFim + "'"
		EndIf

		cQuery += "   AND ( (" + StrTran(cJanela, "#", "SC5") + ") "
		cQuery += "      OR EXISTS (SELECT 1 FROM " + RetSqlName("SC6") + " SC6 "
		cQuery += "                  WHERE SC6.C6_FILIAL = SC5.C5_FILIAL AND SC6.C6_NUM = SC5.C5_NUM "
		cQuery += "                    AND " + StrTran(cJanela, "#", "SC6") + ") "
		cQuery += "      OR EXISTS (SELECT 1 FROM " + RetSqlName("SC9") + " SC9 "
		cQuery += "                  WHERE SC9.C9_FILIAL = '" + FWxFilial("SC9") + "' AND SC9.C9_PEDIDO = SC5.C5_NUM "
		cQuery += "                    AND " + StrTran(cJanela, "#", "SC9") + ") "
		cQuery += "      OR EXISTS (SELECT 1 FROM " + RetSqlName("SD2") + " SD2 "
		cQuery += "                  WHERE SD2.D2_FILIAL = '" + FWxFilial("SD2") + "' AND SD2.D2_PEDIDO = SC5.C5_NUM "
		cQuery += "                    AND " + StrTran(cJanela, "#", "SD2") + ") ) "

	EndIf

	// Ordem fisica: a inclusao entra na fila antes de uma alteracao posterior
	cQuery += " ORDER BY SC5.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, FWxFilial("SC5"))

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 2
			oStmt:SetString(2, PadR(aChave[2], TamSX3("C5_NUM")[1]))
		Else
			oStmt:SetString(2, PadR(cChave, TamSX3("C5_NUM")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Chave do pedido: a mesma que o BJVincula devolveu no orcamento
		cChvPed := (cAlias)->C5_FILIAL + "-" + (cAlias)->C5_NUM
		lDelet  := (cAlias)->DELETADO == "*"

		// Pedido excluido leva os itens excluidos com ele: se a coleta nunca
		// mandou este pedido, ela poe um POST com este payload antes do DELETE,
		// e o POST precisa estar completo.
		If lDelet
			cDelItem := "*"
		Else
			cDelItem := " "
		EndIf

		// ---- Itens (SC6): a quebra e calculada la, comparando com o orcamento
		aItens := {}
		lTudo  := .T.
		lAlgum := .F.
		lResid := .F.

		cQuery := "SELECT C6_FILIAL, C6_NUM, C6_ITEM, C6_PRODUTO, C6_QTDVEN, C6_PRCVEN, C6_QTDENT, C6_BLQ "
		cQuery += "  FROM " + RetSqlName("SC6") + " SC6 "
		cQuery += " WHERE SC6.D_E_L_E_T_ = ? "
		cQuery += "   AND SC6.C6_FILIAL  = ? "
		cQuery += "   AND SC6.C6_NUM     = ? "
		cQuery += " ORDER BY C6_ITEM "

		oStmtIt := FWExecStatement():New(ChangeQuery(cQuery))
		oStmtIt:SetString(1, cDelItem)
		oStmtIt:SetString(2, (cAlias)->C5_FILIAL)
		oStmtIt:SetString(3, (cAlias)->C5_NUM)
		cAliasIt := oStmtIt:OpenAlias()

		While (cAliasIt)->(!Eof())

			oItem := JsonObject():New()
			// Chave do item: a mesma do BJVincula (C6_FILIAL-C6_NUM-C6_ITEM-C6_PRODUTO)
			oItem["chave"]              := (cAliasIt)->C6_FILIAL + "-" + (cAliasIt)->C6_NUM + "-" + (cAliasIt)->C6_ITEM + "-" + (cAliasIt)->C6_PRODUTO
			oItem["produtoChave"]       := FWxFilial("SB1") + "-" + (cAliasIt)->C6_PRODUTO
			oItem["quantidade"]         := (cAliasIt)->C6_QTDVEN
			oItem["vlrUnitario"]        := (cAliasIt)->C6_PRCVEN
			oItem["quantidadeEntregue"] := (cAliasIt)->C6_QTDENT
			aAdd(aItens, oItem)

			// Item encerrado: todo entregue, ou com o saldo eliminado por residuo
			// (C6_BLQ = "R"), que nao sera mais faturado.
			If "R" $ (cAliasIt)->C6_BLQ
				lResid := .T.
			ElseIf (cAliasIt)->C6_QTDENT < (cAliasIt)->C6_QTDVEN
				lTudo := .F.
			EndIf

			If (cAliasIt)->C6_QTDENT > 0
				lAlgum := .T.
			EndIf

			(cAliasIt)->(dbSkip())
		End

		(cAliasIt)->(dbCloseArea())
		oStmtIt:Destroy()

		If Len(aItens) == 0
			lTudo := .F.
		EndIf

		// ---- Liberacao (SC9): so o que ainda nao foi faturado
		lCred := .F.
		lEst  := .F.
		lLib  := .F.

		If !lDelet

			cQuery := "SELECT C9_BLCRED, C9_BLEST "
			cQuery += "  FROM " + RetSqlName("SC9") + " SC9 "
			cQuery += " WHERE SC9.D_E_L_E_T_ = ' ' "
			cQuery += "   AND SC9.C9_FILIAL  = ? "
			cQuery += "   AND SC9.C9_PEDIDO  = ? "
			cQuery += "   AND SC9.C9_NFISCAL = ' ' "

			oStmtIt := FWExecStatement():New(ChangeQuery(cQuery))
			oStmtIt:SetString(1, FWxFilial("SC9"))
			oStmtIt:SetString(2, (cAlias)->C5_NUM)
			cAliasIt := oStmtIt:OpenAlias()

			While (cAliasIt)->(!Eof())

				// Bloqueio preenchido e diferente de "10" (faturado) segura o pedido
				If !Empty((cAliasIt)->C9_BLCRED) .And. AllTrim((cAliasIt)->C9_BLCRED) != "10"
					lCred := .T.
				ElseIf !Empty((cAliasIt)->C9_BLEST) .And. AllTrim((cAliasIt)->C9_BLEST) != "10"
					lEst := .T.
				Else
					lLib := .T.
				EndIf

				(cAliasIt)->(dbSkip())
			End

			(cAliasIt)->(dbCloseArea())
			oStmtIt:Destroy()

		EndIf

		// ---- Notas (SD2 pelo pedido)
		aNotas := {}

		If !lDelet

			cQuery := "SELECT DISTINCT D2_DOC, D2_SERIE, D2_EMISSAO "
			cQuery += "  FROM " + RetSqlName("SD2") + " SD2 "
			cQuery += " WHERE SD2.D_E_L_E_T_ = ' ' "
			cQuery += "   AND SD2.D2_FILIAL  = ? "
			cQuery += "   AND SD2.D2_PEDIDO  = ? "
			cQuery += " ORDER BY D2_EMISSAO, D2_DOC "

			oStmtIt := FWExecStatement():New(ChangeQuery(cQuery))
			oStmtIt:SetString(1, FWxFilial("SD2"))
			oStmtIt:SetString(2, (cAlias)->C5_NUM)
			cAliasIt := oStmtIt:OpenAlias()

			While (cAliasIt)->(!Eof())
				oNota := JsonObject():New()
				oNota["numero"]  := AllTrim((cAliasIt)->D2_DOC)
				oNota["serie"]   := AllTrim((cAliasIt)->D2_SERIE)
				// D2_EMISSAO vem AAAAMMDD; a API pede AAAA-MM-DD
				oNota["emissao"] := SubStr((cAliasIt)->D2_EMISSAO, 1, 4) + "-" + SubStr((cAliasIt)->D2_EMISSAO, 5, 2) + "-" + SubStr((cAliasIt)->D2_EMISSAO, 7, 2)
				aAdd(aNotas, oNota)
				(cAliasIt)->(dbSkip())
			End

			(cAliasIt)->(dbCloseArea())
			oStmtIt:Destroy()

		EndIf

		// ---- Situacao, na precedencia combinada com o usuario
		If lDelet
			cSituac := "pendente"   // so vale para o POST que antecede o DELETE
		ElseIf lTudo .And. lResid
			// Encerrado com saldo eliminado: Cancelado (decisao do usuario,
			// 29/09/2026). O pedido continua existindo, entao vai por POST, com
			// as notas do que chegou a faturar.
			cSituac := "cancelado"
		ElseIf lTudo
			cSituac := "faturado"
		ElseIf lAlgum
			cSituac := "faturado_parcial"
		ElseIf lLibDesc .And. AllTrim((cAlias)->C5_LIBDESC) == "2"
			cSituac := "bloqueado_desconto"
		ElseIf lCred
			cSituac := "bloqueado_credito"
		ElseIf lEst
			cSituac := "bloqueado_estoque"
		ElseIf lLib
			cSituac := "liberado"
		Else
			cSituac := "pendente"
		EndIf

		oJson := JsonObject():New()
		oJson["chave"]     := cChvPed
		oJson["codigoErp"] := AllTrim((cAlias)->C5_NUM)
		oJson["situacao"]  := cSituac
		oJson["itens"]     := aItens
		oJson["notas"]     := aNotas

		// Transportadora (C5_TRANSP). Nil limpa a que estiver gravada la.
		If Empty((cAlias)->A4_NOME)
			oJson["transportadora"] := Nil
		Else
			oTransp := JsonObject():New()
			oTransp["nome"]      := AllTrim((cAlias)->A4_NOME)
			oTransp["documento"] := AllTrim((cAlias)->A4_CGC)
			oJson["transportadora"] := oTransp
		EndIf

		// Origem: pedido da plataforma atualiza o orcamento dele e nunca vira historico.
		// Com o id do orcamento gravado no pedido, a plataforma acha a origem mesmo
		// sem o vinculo da chave.
		oJson["origemPlataforma"] := (AllTrim((cAlias)->C5_ORGPED) == "P")
		If lIdPla .And. !Empty((cAlias)->C5_XIDPLA)
			oJson["orcamentoId"] := AllTrim((cAlias)->C5_XIDPLA)
		EndIf

		// Usados so quando o pedido nao tem orcamento la (digitado no ERP) e
		// entra como historico; no pedido da plataforma sao ignorados.
		oJson["clienteChave"]  := FWxFilial("SA1") + "-" + (cAlias)->C5_CLIENTE + "-" + (cAlias)->C5_LOJACLI
		oJson["vendedorChave"] := FWxFilial("SA3") + "-" + (cAlias)->C5_VEND1
		If Empty((cAlias)->C5_CONDPAG)
			oJson["condicaoPagamentoChave"] := Nil
		Else
			oJson["condicaoPagamentoChave"] := FWxFilial("SE4") + "-" + (cAlias)->C5_CONDPAG
		EndIf
		// C5_EMISSAO vem AAAAMMDD; a API pede AAAA-MM-DD
		oJson["emissao"] := SubStr((cAlias)->C5_EMISSAO, 1, 4) + "-" + SubStr((cAlias)->C5_EMISSAO, 5, 2) + "-" + SubStr((cAlias)->C5_EMISSAO, 7, 2)

		If lDelet
			aAdd(aRet, {cChvPed, oJson, "DELETE"})
		Else
			aAdd(aRet, {cChvPed, oJson, "POST"})
		EndIf

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPSDS
XML das notas de entrada (NF-e e CT-e) importadas pela rotina de importacao
de XML do ERP - cabecalho na SDS, arquivo em disco no servidor. Central de
Notas, fase 2b (11/12/2026).

A chave de integracao e a chave de acesso (DS_CHAVENF): e por ela que a
plataforma identifica o documento, venha do ERP, da SEFAZ ou do upload.
Linha excluida da SDS nao vira DELETE - o documento continua existindo na
SEFAZ; so a importacao foi desfeita aqui.

Sem o arquivo, manda o "resumo" (o que a SDS sabe) com o motivo: o documento
entra na Central sem XML, em vez de sumir do acompanhamento.
@type    User Function
@author  Ricardo P Sotomayor
@since   11/12/2026
@param   cMarca   , character, Marca d'agua UTC
@param   cChave   , character, Chave de acesso a reprocessar
@param   cMarcaFim, character, Fim da janela (UTC)
@param   lEnvDel  , logical  , Nao usado: linha excluida nunca sai daqui
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPSDS(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet    := {}
	Local cAlias  := ""
	Local cQuery  := ""
	Local cChvAce := ""
	Local cModelo := ""
	Local cArq    := ""
	Local cXml    := ""
	Local cEmissa := ""
	Local lXMod   := .F.
	Local lXNome  := .F.
	Local oStmt   := Nil
	Local oJson   := Nil
	Local oResumo := Nil

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .F.

	// DS_XMOD (1 NF-e, 2 CT-e) so existe com a importacao de CT-e ligada;
	// sem ele, tudo e NF-e - mesmo criterio do modelo COMMI010.
	dbSelectArea("SDS")
	lXMod := SDS->(FieldPos("DS_XMOD")) > 0

	// Nome do emitente: DS_NOMEFOR nao existe na tabela e derrubava a coleta
	// ("Invalid column name", 14/12/2026). O nome gravado e o DS_XNOME, campo
	// do importador; sem ele, o resumo vai sem o nome.
	lXNome := SDS->(FieldPos("DS_XNOME")) > 0

	cQuery := "SELECT DS_FILIAL, DS_CHAVENF, DS_ARQUIVO, DS_EMISSA, DS_CNPJ, DS_DOC, DS_SERIE "

	If lXNome
		cQuery += ", DS_XNOME "
	Else
		cQuery += ", ' ' DS_XNOME "
	EndIf

	If lXMod
		cQuery += ", DS_XMOD "
	Else
		cQuery += ", '1' DS_XMOD "
	EndIf

	cQuery += "  FROM " + RetSQLName("SDS") + " SDS "
	cQuery += " WHERE SDS.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SDS.DS_FILIAL  = ? "
	cQuery += "   AND SDS.DS_CHAVENF <> ? "

	If !Empty(cChave)
		cQuery += "   AND SDS.DS_CHAVENF = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SDS.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SDS.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SDS.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, FWxFilial("SDS"))
	oStmt:SetString(2, " ")

	If !Empty(cChave)
		oStmt:SetString(3, PadR(AllTrim(cChave), TamSX3("DS_CHAVENF")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		cChvAce := AllTrim((cAlias)->DS_CHAVENF)                               // DS_CHAVENF -> rota {chave}

		If (cAlias)->DS_XMOD == "2"
			cModelo := "57"                                                     // DS_XMOD 2 -> CT-e
		Else
			cModelo := "55"                                                     // DS_XMOD 1 -> NF-e
		EndIf

		cArq := BJArqSDS(cModelo, cChvAce, AllTrim((cAlias)->DS_ARQUIVO), (cAlias)->DS_EMISSA)
		cXml := ""

		If !Empty(cArq)
			cXml := BJLeArq(cArq)
		EndIf

		oJson := JsonObject():New()

		If !Empty(cXml)
			// Base64: o arquivo vai como esta no disco (UTF-8 ou ISO-8859-1),
			// sem o problema de escapar XML dentro de JSON. A plataforma le o
			// encoding do proprio prologo.
			oJson["xmlBase64"] := Encode64(cXml)
		Else
			cEmissa := (cAlias)->DS_EMISSA

			oResumo := JsonObject():New()
			oResumo["modelo"] := cModelo                                        // DS_XMOD
			oResumo["numero"] := AllTrim((cAlias)->DS_DOC)                      // DS_DOC
			oResumo["serie"]  := AllTrim((cAlias)->DS_SERIE)                    // DS_SERIE

			If !Empty(cEmissa)
				oResumo["dtEmissao"] := SubStr(cEmissa, 1, 4) + "-" + SubStr(cEmissa, 5, 2) + "-" + SubStr(cEmissa, 7, 2)   // DS_EMISSA
			EndIf

			If !Empty((cAlias)->DS_CNPJ)
				oResumo["emitenteDocumento"] := AllTrim((cAlias)->DS_CNPJ)      // DS_CNPJ
			EndIf

			If !Empty((cAlias)->DS_XNOME)
				oResumo["emitenteNome"] := AllTrim((cAlias)->DS_XNOME)          // DS_XNOME
			EndIf

			oResumo["motivo"] := "Arquivo " + AllTrim((cAlias)->DS_ARQUIVO) + " nao encontrado no servidor do ERP."
			oJson["resumo"]   := oResumo

			FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "XML da chave " + cChvAce + " nao encontrado em disco; vai so o resumo.", 0, 0, {})
		EndIf

		aAdd(aRet, {cChvAce, oJson, "POST"})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJArqSDS
Acha no servidor o arquivo XML de um documento importado. A pasta e a da
rotina de importacao (COMMI010/COMXCTE), relativa ao StartPath do ambiente:
<StartPath>\NFE|CTE\<CNPJ da filial>\ENTRADA\LIDO\<ano>\<mes>\, com ano e
mes da EMISSAO e o mes sem zero a esquerda. Depois de importado o arquivo e
renomeado para <chave>.xml; DS_ARQUIVO pode guardar o nome original.

A troca de nome do modelo e fragil (apaga o destino e renomeia antes de
copiar), entao procura tambem em ENTRADA\ e ENTRADA\ERRO\.
@type    Static Function
@author  Ricardo P Sotomayor
@since   11/12/2026
@param   cModelo, character, "55" NF-e ou "57" CT-e
@param   cChvAce, character, Chave de acesso
@param   cNomArq, character, DS_ARQUIVO
@param   cEmissa, character, DS_EMISSA (AAAAMMDD)
@return  character, Caminho do arquivo, ou vazio quando nao achou
/*/
Static Function BJArqSDS(cModelo, cChvAce, cNomArq, cEmissa)

	Local cRet    := ""
	Local cBase   := ""
	Local cPasta  := ""
	Local aPastas := {}
	Local aNomes  := {}
	Local nP      := 0
	Local nN      := 0

	If cModelo == "57"
		cPasta := "CTE"
	Else
		cPasta := "NFE"
	EndIf

	cBase := AllTrim(GetPvProfString(GetEnvServer(), "StartPath", "", GetADV97())) + cPasta + "\" + AllTrim(SM0->M0_CGC) + "\ENTRADA\"

	If !Empty(cEmissa)
		aAdd(aPastas, cBase + "LIDO\" + cValToChar(Year(SToD(cEmissa))) + "\" + cValToChar(Month(SToD(cEmissa))) + "\")
	EndIf

	aAdd(aPastas, cBase)
	aAdd(aPastas, cBase + "ERRO\")

	aAdd(aNomes, cChvAce + ".xml")

	If !Empty(cNomArq) .And. !(Lower(cNomArq) == Lower(cChvAce + ".xml"))
		aAdd(aNomes, cNomArq)
	EndIf

	// Sem Exit: os lacos param quando acham (PAT do projeto)
	nP := 1
	While Empty(cRet) .And. nP <= Len(aPastas)
		nN := 1
		While Empty(cRet) .And. nN <= Len(aNomes)
			If File(aPastas[nP] + aNomes[nN])
				cRet := aPastas[nP] + aNomes[nN]
			EndIf
			nN += 1
		End
		nP += 1
	End

Return cRet

/*/{Protheus.doc} BJLeArq
Le um arquivo do servidor inteiro, como esta no disco (sem tirar quebras de
linha nem converter encoding).
@type    Static Function
@author  Ricardo P Sotomayor
@since   11/12/2026
@param   cArq, character, Caminho do arquivo no servidor
@return  character, Conteudo, ou vazio quando nao abriu
/*/
Static Function BJLeArq(cArq)

	Local cRet := ""
	Local nHdl := -1
	Local nTam := 0

	nHdl := FOpen(cArq, 0)   // 0 = somente leitura

	If nHdl < 0
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Nao foi possivel abrir " + cArq + " (FError " + cValToChar(FError()) + ").", 0, 0, {})
	Else
		nTam := FSeek(nHdl, 0, 2)   // 2 = a partir do fim: devolve o tamanho
		FSeek(nHdl, 0, 0)           // 0 = volta ao inicio

		If nTam > 0
			cRet := Space(nTam)
			FRead(nHdl, @cRet, nTam)
		EndIf

		FClose(nHdl)
	EndIf

Return cRet

/*/{Protheus.doc} BJMAPXML
XML autorizado das notas de saida - SF2 e TSS.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPXML(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aChave   := {}
	Local cAlias   := ""
	Local cQuery   := ""
	Local cChvNota := ""
	Local cXml     := ""
	Local oStmt    := Nil
	Local oJson    := Nil

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT F2_FILIAL, F2_DOC, F2_SERIE, F2_CLIENTE, F2_LOJA, F2_FORMUL, F2_TIPO "
	cQuery += "  FROM " + RetSQLName("SF2") + " SF2 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SF2.F2_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SF2.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += "   AND SF2.F2_CHVNFE <> ? "

	If !Empty(cChave)
		cQuery += "   AND SF2.F2_DOC = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SF2.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SF2.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SF2.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SF2"))
	oStmt:SetString(3, " ")

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 2
			oStmt:SetString(4, PadR(aChave[2], TamSX3("F2_DOC")[1]))
		Else
			oStmt:SetString(4, PadR(cChave, TamSX3("F2_DOC")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Mesma chave do mapeador da nota (X2_UNICO da SF2)
		cChvNota := (cAlias)->F2_FILIAL  + "-" + ;
		            (cAlias)->F2_DOC     + "-" + ;
		            (cAlias)->F2_SERIE   + "-" + ;
		            (cAlias)->F2_CLIENTE + "-" + ;
		            (cAlias)->F2_LOJA    + "-" + ;
		            (cAlias)->F2_FORMUL  + "-" + ;
		            (cAlias)->F2_TIPO

		cXml := BJXmlTSS((cAlias)->F2_DOC, (cAlias)->F2_SERIE)

		If !Empty(cXml)

			// O contrato aceita "xml" OU "xmlBase64" - nunca os dois; mandar os dois
			// e 400, porque nao haveria como saber qual e o arquivo verdadeiro.
			// Base64 evita o problema de escapar XML dentro de JSON.
			//
			// **Os dois documentos da API discordam sobre esta rota.** O
			// endpoints.md descreve corpo JSON e traz o curl com
			// "Content-Type: application/json" e -d '{"xmlBase64":"..."}'; o
			// testes-swagger.json anota que a rota usa multipart/form-data com
			// arquivo. Seguimos o endpoints.md, que e o documento de contrato e o
			// unico com exemplo executavel. Se o primeiro envio voltar 415, e este o
			// motivo, e o caminho passa a ser multipart - que o FWRest nao monta
			// sozinho.
			oJson := JsonObject():New()
			oJson["xmlBase64"] := Encode64(cXml)

			aAdd(aRet, {cChvNota, oJson, "POST"})
		EndIf

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJXmlTSS
Recupera o XML autorizado de uma NF-e no TSS.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cDoc  , character, Numero do documento (F2_DOC)
@param   cSerie, character, Serie do documento (F2_SERIE)
@return  character, nfeProc completo, ou vazio quando nao localizado
/*/
Static Function BJXmlTSS(cDoc, cSerie)

	Local cRet    := ""
	Local cUrl    := PadR(GetMV("MV_SPEDURL"), 250)
	Local cXmlNfe := ""
	Local cXmlPrt := ""
	Local cVersao := "4.00"
	Local cTrecho := ""
	Local nPos    := 0
	Local nIni    := 0
	Local nFim    := 0
	Local oWs     := Nil
	Local oNota   := Nil

	Default cDoc   := ""
	Default cSerie := ""

	If Empty(cDoc)
		Return ""
	EndIf

	cDoc   := PadR(cDoc, TamSX3("F2_DOC")[1])
	cSerie := PadR(cSerie, TamSX3("F2_SERIE")[1])

	oWs := WSNFeSBRA():New()
	oWs:cUSERTOKEN        := "TOTVS"
	oWs:cID_ENT           := RetIdEnti()
	oWs:nDIASPARAEXCLUSAO := 0
	oWs:_URL              := AllTrim(cUrl) + "/NFeSBRA.apw"
	oWs:oWSNFEID          := NFESBRA_NFES2():New()
	oWs:oWSNFEID:oWSNotas := NFESBRA_ARRAYOFNFESID2():New()

	aAdd(oWs:oWSNFEID:oWSNotas:oWSNFESID2, NFESBRA_NFESID2():New())

	// O identificador e serie + documento, nessa ordem - mesma chave que o DANFE
	// monta em aNotas[4] + aNotas[5]
	aTail(oWs:oWSNFEID:oWSNotas:oWSNFESID2):cID := (cSerie + cDoc)

	// O cliente do webservice guarda a resposta SOAP ja lida, em nos de XML da
	// thread. Sem liberar, uma coleta de milhares de notas acumulava tudo na
	// mesma thread ate o "Too many XML Dynamic Nodes (over 262143 nodes)" - e a
	// coleta ficava cada vez mais lenta. Libera em toda saida daqui em diante; o
	// XML sai copiado para variaveis de texto antes.
	If !oWs:RETORNANOTASNX()
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "TSS nao respondeu para " + AllTrim(cSerie) + "/" + AllTrim(cDoc) + ": " + GetWscError(1), 0, 0, {})
		FreeObj(oWs)
		Return ""
	EndIf

	If Len(oWs:oWSRETORNANOTASNXRESULT:OWSNOTAS:OWSNFES5) == 0
		FreeObj(oWs)
		Return ""
	EndIf

	oNota   := oWs:oWSRETORNANOTASNXRESULT:OWSNOTAS:OWSNFES5[1]
	cXmlNfe := AllTrim(oNota:oWSNFE:CXML)
	cXmlPrt := AllTrim(oNota:oWSNFE:CXMLPROT)

	oNota := Nil
	FreeObj(oWs)

	// O nfeProc leva uma unica declaracao, a do envelope. Se cada pedaco vier com
	// a sua, o resultado tem tres - e deixa de ser XML valido no primeiro parser
	// que encostar nele.
	If Left(cXmlNfe, 5) == "<?xml"
		nPos := At("?>", cXmlNfe)
		If nPos > 0
			cXmlNfe := AllTrim(SubStr(cXmlNfe, nPos + 2))
		EndIf
	EndIf

	If Left(cXmlPrt, 5) == "<?xml"
		nPos := At("?>", cXmlPrt)
		If nPos > 0
			cXmlPrt := AllTrim(SubStr(cXmlPrt, nPos + 2))
		EndIf
	EndIf

	If Empty(cXmlNfe)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "TSS devolveu a nota " + AllTrim(cSerie) + "/" + AllTrim(cDoc) + " sem o XML.", 0, 0, {})
		Return ""
	EndIf

	// Sem protocolo nao ha nfeProc: seria um envelope de autorizacao sem a
	// autorizacao dentro. Melhor contar como "sem XML" e tentar de novo no ciclo
	// seguinte, quando a nota tiver sido autorizada.
	If Empty(cXmlPrt)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Nota " + AllTrim(cSerie) + "/" + AllTrim(cDoc) + " sem protocolo no TSS. " + ;
			"Ainda nao autorizada? XML nao enviado.", 0, 0, {})
		Return ""
	EndIf

	// A versao do layout sai do proprio XML: o nfeProc declara a mesma versao da
	// NF-e que envelopa. Chumbar "4.00" funciona enquanto todas as notas forem
	// 4.00 e para de funcionar em silencio na proxima mudanca de layout.
	nPos := At("<infNFe", cXmlNfe)

	If nPos > 0
		cTrecho := SubStr(cXmlNfe, nPos, 300)
		nIni    := At('versao="', cTrecho)

		If nIni > 0
			cTrecho := SubStr(cTrecho, nIni + 8)
			nFim    := At('"', cTrecho)

			If nFim > 1
				cVersao := SubStr(cTrecho, 1, nFim - 1)
			EndIf
		EndIf
	EndIf

	cRet := '<?xml version="1.0" encoding="UTF-8"?>' + ;
		'<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="' + cVersao + '">' + ;
		cXmlNfe + cXmlPrt + ;
		'</nfeProc>'

Return cRet

/*/{Protheus.doc} BJMAPXNE
XML autorizado das notas de entrada de formulario proprio - SF1 e TSS.
Decisao do usuario (17/12/2026): a NF-e de entrada emitida pela empresa
(devolucao de venda etc.) entra na Central de Notas como a de saida. A SEFAZ
nao devolve a empresa, pela distribuicao, a nota que ela mesma emitiu: o XML
so existe no TSS, por isso sai daqui, pela mesma BJXmlTSS da saida.
@type    User Function
@author  Ricardo P Sotomayor
@since   17/12/2026
@param   cMarca   , character, Marca d'agua UTC
@param   cChave   , character, Chave de integracao a reprocessar
@param   cMarcaFim, character, Fim da janela (Gerar com periodo)
@param   lEnvDel  , logical  , Envia deletados?
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPXNE(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aChave   := {}
	Local cAlias   := ""
	Local cQuery   := ""
	Local cChvNota := ""
	Local cXml     := ""
	Local oStmt    := Nil
	Local oJson    := Nil

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// So formulario proprio (F1_FORMUL = 'S') com chave de acesso: nota de
	// terceiro nao tem XML no TSS da empresa, e a plataforma recusa (409).
	cQuery := "SELECT F1_FILIAL, F1_DOC, F1_SERIE, F1_FORNECE, F1_LOJA, F1_FORMUL, F1_TIPO "
	cQuery += "  FROM " + RetSQLName("SF1") + " SF1 "
	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SF1.F1_FILIAL = ? "

	// Mesma regra do BJMAPXML: na carga inicial o excluido nunca chegou a
	// plataforma; com "Envia deletados? = Nao" nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SF1.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += "   AND SF1.F1_FORMUL = 'S' "
	cQuery += "   AND SF1.F1_CHVNFE <> ? "

	If !Empty(cChave)
		cQuery += "   AND SF1.F1_DOC = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SF1.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SF1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SF1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SF1"))
	oStmt:SetString(3, " ")

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 2
			oStmt:SetString(4, PadR(aChave[2], TamSX3("F1_DOC")[1]))
		Else
			oStmt:SetString(4, PadR(cChave, TamSX3("F1_DOC")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Mesma chave do mapeador da nota (BJMAPNFE, X2_UNICO da SF1)
		cChvNota := (cAlias)->F1_FILIAL  + "-" + ;
		            (cAlias)->F1_DOC     + "-" + ;
		            (cAlias)->F1_SERIE   + "-" + ;
		            (cAlias)->F1_FORNECE + "-" + ;
		            (cAlias)->F1_LOJA    + "-" + ;
		            (cAlias)->F1_FORMUL  + "-" + ;
		            (cAlias)->F1_TIPO

		// No TSS a entrada propria tem o mesmo ID (serie + documento) da saida.
		cXml := BJXmlTSS((cAlias)->F1_DOC, (cAlias)->F1_SERIE)

		If !Empty(cXml)
			// Mesmo contrato do XML da saida: "xmlBase64", nunca junto com "xml".
			oJson := JsonObject():New()
			oJson["xmlBase64"] := Encode64(cXml) // TSS nfeProc -> nota_entrada_xml.conteudo

			aAdd(aRet, {cChvNota, oJson, "POST"})
		EndIf

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJMAPNFE
Notas de entrada - SF1 (cabecalho) e SD1 (itens).
@type    User Function
@author  Ricardo P Sotomayor
@since   08/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPNFE(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aChave   := {}
	Local aItens   := {}
	Local cAlias   := ""
	Local cQuery   := ""
	Local cChvNota := ""
	Local cChvAnt  := ""
	Local cVrbAnt  := ""
	Local cChvAux  := ""
	Local cPartic  := ""
	Local nStNota  := 0
	Local oStmt    := Nil
	Local oJson    := Nil
	Local oItem    := Nil
	Local lCond    := SF1->(FieldPos("F1_COND"))    > 0
	Local lEntrad  := SF1->(FieldPos("F1_DTDIGIT")) > 0
	Local lMerc    := SF1->(FieldPos("F1_VALMERC")) > 0
	Local lDesc    := SF1->(FieldPos("F1_DESCONT")) > 0
	Local lIcms    := SF1->(FieldPos("F1_VALICM"))  > 0
	Local lSt      := SF1->(FieldPos("F1_VALSOLI")) > 0
	Local lIpi     := SF1->(FieldPos("F1_VALIPI"))  > 0
	Local lFrete   := SF1->(FieldPos("F1_FRETE"))   > 0
	Local lSeguro  := SF1->(FieldPos("F1_SEGURO"))  > 0
	Local lDespes  := SF1->(FieldPos("F1_DESPESA")) > 0
	Local lMens    := SF1->(FieldPos("F1_MENNOTA")) > 0
	Local lLocal   := SD1->(FieldPos("D1_LOCAL"))   > 0
	Local lVUnit   := SD1->(FieldPos("D1_VUNIT"))   > 0
	Local lItDesc  := SD1->(FieldPos("D1_VALDESC")) > 0
	Local lItIcms  := SD1->(FieldPos("D1_VALICM"))  > 0
	Local lItSt    := SD1->(FieldPos("D1_ICMSRET")) > 0
	Local lItIpi   := SD1->(FieldPos("D1_VALIPI"))  > 0
	Local lItAlIpi := SD1->(FieldPos("D1_IPI"))     > 0
	Local lItAlIcm := SD1->(FieldPos("D1_PICM"))    > 0
	Local lItPeso  := SD1->(FieldPos("D1_PESO"))    > 0
	Local lItOrig  := SD1->(FieldPos("D1_NFORI")) > 0 .And. SD1->(FieldPos("D1_SERIORI")) > 0 .And. SD1->(FieldPos("D1_ITEMORI")) > 0
	Local lStatus  := SF1->(FieldPos("F1_STATUS"))  > 0
	Local lNatur   := SF1->(FieldPos("F1_NATUREZ")) > 0
	Local lItTes   := SD1->(FieldPos("D1_TES"))     > 0
	Local lItCc    := SD1->(FieldPos("D1_CC"))      > 0
	Local lItPed   := SD1->(FieldPos("D1_PEDIDO")) > 0 .And. SD1->(FieldPos("D1_ITEMPC")) > 0
	Local nRecAnt  := 0

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	cQuery := "SELECT SF1.R_E_C_N_O_ AS REC_CAB, F1_FILIAL, F1_DOC, F1_SERIE, F1_FORNECE, F1_LOJA, F1_FORMUL, SF1.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       F1_TIPO, F1_ESPECIE, F1_EMISSAO, F1_CHVNFE, F1_VALBRUT, F1_DUPL, F1_PREFIXO, "
	cQuery += "       D1_FILIAL, D1_DOC, D1_SERIE, D1_FORNECE, D1_LOJA, D1_ITEM, D1_COD, "
	cQuery += "       D1_QUANT, D1_TOTAL, D1_CF, SD1.D_E_L_E_T_ AS ITEM_DELETADO "

	If lCond
		cQuery += ", F1_COND "
	EndIf
	If lEntrad
		cQuery += ", F1_DTDIGIT "
	EndIf
	If lMerc
		cQuery += ", F1_VALMERC "
	EndIf
	If lDesc
		cQuery += ", F1_DESCONT "
	EndIf
	If lIcms
		cQuery += ", F1_VALICM "
	EndIf
	If lSt
		cQuery += ", F1_VALSOLI "
	EndIf
	If lIpi
		cQuery += ", F1_VALIPI "
	EndIf
	If lFrete
		cQuery += ", F1_FRETE "
	EndIf
	If lSeguro
		cQuery += ", F1_SEGURO "
	EndIf
	If lDespes
		cQuery += ", F1_DESPESA "
	EndIf
	If lMens
		cQuery += ", F1_MENNOTA "
	EndIf
	If lLocal
		cQuery += ", D1_LOCAL "
	EndIf
	If lVUnit
		cQuery += ", D1_VUNIT "
	EndIf
	If lItDesc
		cQuery += ", D1_VALDESC "
	EndIf
	If lItIcms
		cQuery += ", D1_VALICM "
	EndIf
	If lItSt
		cQuery += ", D1_ICMSRET "
	EndIf
	If lItIpi
		cQuery += ", D1_VALIPI "
	EndIf
	If lItAlIpi
		cQuery += ", D1_IPI "
	EndIf
	If lItAlIcm
		cQuery += ", D1_PICM "
	EndIf
	If lItPeso
		cQuery += ", D1_PESO "
	EndIf
	If lItOrig
		cQuery += ", D1_NFORI, D1_SERIORI, D1_ITEMORI "
	EndIf
	If lStatus
		cQuery += ", F1_STATUS "
	EndIf
	If lNatur
		cQuery += ", F1_NATUREZ "
	EndIf
	If lItTes
		cQuery += ", D1_TES "
	EndIf
	If lItCc
		cQuery += ", D1_CC "
	EndIf
	If lItPed
		cQuery += ", D1_PEDIDO, D1_ITEMPC "
	EndIf

	// O JOIN inclui itens ativos e excluidos; o D_E_L_E_T_ vira delete no JSON.
	//
	// Sao SETE campos, e nao os cinco do relacionamento classico: D1_FORMUL e
	// D1_TIPO entram porque duas linhas da SF1 podem compartilhar os outros cinco
	// - uma compra "N" e uma devolucao "D" do mesmo documento, por exemplo. Com
	// cinco campos o JOIN multiplicaria os itens de uma nota pelos da outra, e a
	// quebra por documento juntaria as duas num payload so, com o dobro de itens.
	cQuery += "  FROM " + RetSQLName("SF1") + " SF1 "
	cQuery += "  LEFT JOIN " + RetSQLName("SD1") + " SD1 "
	cQuery += "    ON SD1.D1_FILIAL  = SF1.F1_FILIAL "
	cQuery += "   AND SD1.D1_DOC     = SF1.F1_DOC "
	cQuery += "   AND SD1.D1_SERIE   = SF1.F1_SERIE "
	cQuery += "   AND SD1.D1_FORNECE = SF1.F1_FORNECE "
	cQuery += "   AND SD1.D1_LOJA    = SF1.F1_LOJA "
	cQuery += "   AND SD1.D1_FORMUL  = SF1.F1_FORMUL "
	cQuery += "   AND SD1.D1_TIPO    = SF1.F1_TIPO "

	// Sem filtro de D_E_L_E_T_ nos itens, nem na carga inicial: o item excluido
	// vai com delete no proprio item. Excluir um item que a plataforma nunca
	// recebeu nao faz nada. So "Envia deletados? = Nao" corta o item excluido,
	// e o corte vai no ON: no WHERE ele derrubaria junto a nota inteira que so
	// tem itens excluidos.
	If !lEnvDel
		cQuery += "   AND SD1.D_E_L_E_T_ = ' ' "
	EndIf

	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SF1.F1_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SF1.D_E_L_E_T_ = ' ' "
	Else
		// Linha excluida so vira DELETE se a chave nao tiver outra linha ativa -
		// mesma regra da nota de saida (BJMAPNFS).
		cQuery += "   AND (SF1.D_E_L_E_T_ = ' ' OR NOT EXISTS (SELECT 1 FROM " + RetSQLName("SF1") + " ATV "
		cQuery += "        WHERE ATV.D_E_L_E_T_ = ' ' AND ATV.F1_FILIAL = SF1.F1_FILIAL AND ATV.F1_DOC = SF1.F1_DOC "
		cQuery += "          AND ATV.F1_SERIE = SF1.F1_SERIE AND ATV.F1_FORNECE = SF1.F1_FORNECE AND ATV.F1_LOJA = SF1.F1_LOJA "
		cQuery += "          AND ATV.F1_FORMUL = SF1.F1_FORMUL AND ATV.F1_TIPO = SF1.F1_TIPO)) "
	EndIf

	If !Empty(cChave)
		// cChave e a chave de integracao: filial-documento-serie-fornecedor-loja-
		// formulario-tipo.
		// Filtra pelo documento, que e a parte 2 e nunca vem vazia. Se houver mais
		// de uma nota com esse numero, todas sobem - cada uma com a sua chave, e o
		// POST e upsert.
		cQuery += "   AND SF1.F1_DOC = ? "
	Else
		If !Empty(cMarca)

			// Quem decide e o cabecalho: nota e documento fechado, e o que muda nela
			// muda a SF1. O JOIN traz todos os itens, entao o payload vai sempre
			// completo - cabecalho e itens -, nao um pedaco.
			// A excecao e o contas a pagar (decisao do usuario, 14/12/2026): as
			// parcelas vao dentro da nota, e a baixa ou a troca de vencimento muda
			// so a SE2. Sem o EXISTS o saldo ficaria parado na plataforma. O titulo
			// excluido tambem conta: e o que tira a parcela da nota.
			cQuery += "   AND (SF1.S_T_A_M_P_ >= '" + cMarca + "' "

			If !Empty(cMarcaFim)
				cQuery += "   AND SF1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
			EndIf

			cQuery += "     OR (SF1.F1_DUPL <> ' ' AND EXISTS (SELECT 1 FROM " + RetSQLName("SE2") + " TIT "
			cQuery += "         WHERE TIT.E2_FILIAL  = '" + FWxFilial("SE2") + "' "
			cQuery += "           AND TIT.E2_PREFIXO = SF1.F1_PREFIXO "
			cQuery += "           AND TIT.E2_NUM     = SF1.F1_DUPL "
			cQuery += "           AND TIT.E2_FORNECE = SF1.F1_FORNECE "
			cQuery += "           AND TIT.E2_LOJA    = SF1.F1_LOJA "
			cQuery += "           AND TIT.S_T_A_M_P_ >= '" + cMarca + "' "

			If !Empty(cMarcaFim)
				cQuery += "           AND TIT.S_T_A_M_P_ <= '" + cMarcaFim + "' "
			EndIf

			cQuery += "     ))) "

		EndIf
	EndIf

	// Ordem de geracao fisica: uma inclusao sempre entra na fila antes de uma
	// alteracao/exclusao posterior. O REC_CAB tambem separa duas geracoes que
	// reutilizem a mesma chave logica; os itens ficam na ordem em que nasceram.
	cQuery += " ORDER BY SF1.R_E_C_N_O_, SD1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SF1"))

	If !Empty(cChave)
		cChvAux := AllTrim(cChave)
		If At("-", cChvAux) > 0
			cChvAux := SubStr(cChvAux, At("-", cChvAux) + 1)
		EndIf
		aChave := U_BJPARTES(cChvAux)

		If Len(aChave) >= 1
			oStmt:SetString(3, PadR(aChave[1], TamSX3("F1_DOC")[1]))
		Else
			oStmt:SetString(3, PadR(cChvAux, TamSX3("F1_DOC")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Chave de integracao da nota: a chave unica da SF1 (X2_UNICO), na mesma
		// ordem - filial, documento, serie, fornecedor, loja, formulario e tipo.
		// O F1_TIPO entrou em 22/09/2026 (antes ficava de fora).
		cChvNota := (cAlias)->F1_FILIAL  + "-" + ;
		            (cAlias)->F1_DOC     + "-" + ;
		            (cAlias)->F1_SERIE   + "-" + ;
		            (cAlias)->F1_FORNECE + "-" + ;
		            (cAlias)->F1_LOJA    + "-" + ;
		            (cAlias)->F1_FORMUL  + "-" + ;
		            (cAlias)->F1_TIPO

		If (cAlias)->REC_CAB != nRecAnt

			// Fecha a nota anterior antes de comecar a proxima.
			If !Empty(cChvAnt)
				oJson["itens"] := aItens

				If !lSt
					oJson["vlrIcmsSt"] := nStNota
				EndIf

				aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
			EndIf

			aItens  := {}
			nStNota := 0
			oJson   := JsonObject():New()

			oJson["chave"]     := cChvNota
			oJson["codigoErp"] := AllTrim((cAlias)->F1_DOC)
			oJson["numero"]    := AllTrim((cAlias)->F1_DOC)
			oJson["vlrBruto"]  := (cAlias)->F1_VALBRUT
			oJson["ativo"]     := .T.

			// O participante muda com o tipo, e so um dos dois campos vai
			// preenchido. A API aceita o que vier e nao impoe a combinacao.
			cPartic := (cAlias)->F1_FORNECE + "-" + (cAlias)->F1_LOJA

			If AllTrim((cAlias)->F1_TIPO) == "D"
				oJson["clienteChave"]     := FWxFilial("SA1") + "-" + cPartic
				oJson["fornecedorChave"]  := Nil
			Else
				oJson["fornecedorChave"]  := FWxFilial("SA2") + "-" + cPartic
				oJson["clienteChave"]     := Nil
			EndIf

			oJson["serie"]         := IIf(Empty((cAlias)->F1_SERIE), Nil, AllTrim((cAlias)->F1_SERIE))
			oJson["especieFiscal"] := IIf(Empty((cAlias)->F1_ESPECIE), Nil, AllTrim((cAlias)->F1_ESPECIE))
			oJson["tipo"]          := IIf(Empty((cAlias)->F1_TIPO), Nil, AllTrim((cAlias)->F1_TIPO))
			oJson["chaveNfe"]      := IIf(Empty((cAlias)->F1_CHVNFE), Nil, AllTrim((cAlias)->F1_CHVNFE))

			// F1_DUPL diz se a nota gerou contas a pagar (usuario, 14/10/2026),
			// como o F2_DUPL na saida. Vai sempre, mesmo vazio - vazio e "nao
			// gerou"; omitido a plataforma trataria como "nao sei".
			oJson["duplicata"]     := AllTrim((cAlias)->F1_DUPL) // SF1.F1_DUPL -> notaEntrada.duplicata/geraDuplicata

			// Parcelas do contas a pagar (decisao do usuario, 14/12/2026). Vai
			// sempre: lista vazia e informacao ("sem titulo"), e omitida a
			// plataforma entende "integracao antiga".
			If Empty((cAlias)->F1_DUPL) .Or. AllTrim((cAlias)->F1_TIPO) == "D"
				oJson["parcelas"] := {}
			Else
				oJson["parcelas"] := BJParcSE2((cAlias)->F1_PREFIXO, (cAlias)->F1_DUPL, (cAlias)->F1_FORNECE, (cAlias)->F1_LOJA) // SE2 -> notas_entrada.parcelas
			EndIf

			oJson["dtEmissao"] := Nil
			If !Empty((cAlias)->F1_EMISSAO)
				oJson["dtEmissao"] := FWDateTo8601(SToD((cAlias)->F1_EMISSAO))
			EndIf

			// dtNfe: a data de autorizacao acompanha a emissao quando a nota ja tem
			// chave.
			If Empty((cAlias)->F1_CHVNFE) .Or. Empty((cAlias)->F1_EMISSAO)
				oJson["dtNfe"] := Nil
			Else
				oJson["dtNfe"] := FWDateTo8601(SToD((cAlias)->F1_EMISSAO))
			EndIf

			If lEntrad .And. !Empty((cAlias)->F1_DTDIGIT)
				oJson["dtEntrada"] := FWDateTo8601(SToD((cAlias)->F1_DTDIGIT))
			Else
				oJson["dtEntrada"] := Nil
			EndIf

			If lCond
				oJson["condicaoChave"]  := FWxFilial("SE4") + "-" + (cAlias)->F1_COND
			EndIf

			If lMerc
				oJson["vlrMercadoria"] := (cAlias)->F1_VALMERC
				oJson["vlrItens"]      := (cAlias)->F1_VALMERC
			Else
				oJson["vlrMercadoria"] := 0
				oJson["vlrItens"]      := 0
			EndIf

			If lDesc
				oJson["vlrDesconto"] := (cAlias)->F1_DESCONT
			Else
				oJson["vlrDesconto"] := 0
			EndIf

			If lIcms
				oJson["vlrIcms"] := (cAlias)->F1_VALICM
			Else
				oJson["vlrIcms"] := 0
			EndIf

			// ICMS-ST do cabecalho: este dicionario nao tem F1_VALSOLI, e o valor
			// existe no item, em D1_ICMSRET ("ICMS Solid."). Sem soma-lo, a nota
			// subiria com ST zerado tendo o dado na propria SD1 - erro silencioso
			// num campo fiscal. Quando o campo de cabecalho existir, ele prevalece:
			// e o total que o proprio ERP fechou.
			If lSt
				oJson["vlrIcmsSt"] := (cAlias)->F1_VALSOLI
			EndIf

			If lIpi
				oJson["vlrIpi"] := (cAlias)->F1_VALIPI
			Else
				oJson["vlrIpi"] := 0
			EndIf

			If lFrete
				oJson["vlrFrete"] := (cAlias)->F1_FRETE
			Else
				oJson["vlrFrete"] := 0
			EndIf

			If lSeguro
				oJson["vlrSeguro"] := (cAlias)->F1_SEGURO
			Else
				oJson["vlrSeguro"] := 0
			EndIf

			If lDespes
				oJson["vlrDespesa"] := (cAlias)->F1_DESPESA
			Else
				oJson["vlrDespesa"] := 0
			EndIf

			If lMens
				oJson["mensagem"] := IIf(Empty((cAlias)->F1_MENNOTA), Nil, AllTrim((cAlias)->F1_MENNOTA))
			EndIf

			// Classificacao no ERP (Central de Notas, fase 4, 12/12/2026). O
			// F1_STATUS vai sempre, mesmo vazio: vazio e informacao, e omitido a
			// plataforma entende "integracao antiga". Quem decide pre-nota x
			// classificada e a plataforma, pela TES dos itens (pre-nota = sem TES).
			If lStatus
				oJson["statusErp"] := AllTrim((cAlias)->F1_STATUS) // SF1.F1_STATUS -> notas_entrada.statusErp
			EndIf
			If lNatur
				If Empty((cAlias)->F1_NATUREZ)
					oJson["natureza"] := Nil
				Else
					oJson["natureza"] := AllTrim((cAlias)->F1_NATUREZ) // SF1.F1_NATUREZ -> notas_entrada.natureza
				EndIf
			EndIf

			cChvAnt := cChvNota
			nRecAnt  := (cAlias)->REC_CAB
			cVrbAnt := "POST"
			If (cAlias)->DELETADO == "*"
				cVrbAnt := "DELETE"
			EndIf
		EndIf

		// Linha sem item e a nota que o LEFT JOIN trouxe sozinha.
		If !Empty((cAlias)->D1_ITEM)

			oItem := JsonObject():New()

			// Chave do item: a chave unica da SD1 (X2_UNICO) - filial, documento,
			// serie, fornecedor, loja, produto e item. Item nao tem codigoErp: so e
			// visto dentro da nota.
			oItem["chave"]         := (cAlias)->D1_FILIAL  + "-" + ;
			                          (cAlias)->D1_DOC     + "-" + ;
			                          (cAlias)->D1_SERIE   + "-" + ;
			                          (cAlias)->D1_FORNECE + "-" + ;
			                          (cAlias)->D1_LOJA    + "-" + ;
			                          (cAlias)->D1_COD     + "-" + ;
			                          (cAlias)->D1_ITEM
			oItem["item"]          := Val((cAlias)->D1_ITEM)
			oItem["produtoChave"]  := FWxFilial("SB1") + "-" + (cAlias)->D1_COD
			oItem["quantidade"]    := (cAlias)->D1_QUANT
			oItem["vlrTotal"]      := (cAlias)->D1_TOTAL
			oItem["ativo"]         := .T.
			oItem["delete"]        := !Empty((cAlias)->ITEM_DELETADO)

			oItem["cfop"] := IIf(Empty((cAlias)->D1_CF), Nil, AllTrim((cAlias)->D1_CF))

			If lLocal
				oItem["armazemChave"]  := FWxFilial("NNR") + "-" + (cAlias)->D1_LOCAL
			EndIf

			If lVUnit
				oItem["vlrUnitario"] := (cAlias)->D1_VUNIT
			Else
				oItem["vlrUnitario"] := 0
			EndIf

			If lItDesc
				oItem["vlrDesconto"] := (cAlias)->D1_VALDESC
			Else
				oItem["vlrDesconto"] := 0
			EndIf

			If lItIcms
				oItem["vlrIcms"] := (cAlias)->D1_VALICM
			Else
				oItem["vlrIcms"] := 0
			EndIf

			If lItSt
				oItem["vlrIcmsSt"] := (cAlias)->D1_ICMSRET
				nStNota += (cAlias)->D1_ICMSRET
			Else
				oItem["vlrIcmsSt"] := 0
			EndIf

			If lItIpi
				oItem["vlrIpi"] := (cAlias)->D1_VALIPI
			Else
				oItem["vlrIpi"] := 0
			EndIf

			// Aliquotas do item para o relatorio de Compras (decisao do usuario,
			// 13/10/2026): calcular pelo valor erra com base reduzida e ST, entao
			// vao as do proprio documento. Sem o campo, nao manda: a plataforma
			// guarda nulo, e nao um zero que pareceria isento.
			If lItAlIpi
				oItem["aliqIpi"] := (cAlias)->D1_IPI // SD1.D1_IPI -> notas_entrada_itens.aliqIpi
			EndIf
			If lItAlIcm
				oItem["aliqIcms"] := (cAlias)->D1_PICM // SD1.D1_PICM -> notas_entrada_itens.aliqIcms
			EndIf

			If lItPeso
				oItem["peso"] := (cAlias)->D1_PESO
			EndIf

			// Nota de saida que o item devolve (decisao do usuario, 17/11/2026):
			// liga o retorno de comodato a remessa, para o saldo por remessa na
			// Posicao de Cliente. So vai quando o item tem origem.
			If lItOrig .And. !Empty((cAlias)->D1_NFORI)
				oItem["notaOrigem"]  := AllTrim((cAlias)->D1_NFORI)   // SD1.D1_NFORI   -> notas_entrada_itens.notaOrigem
				oItem["serieOrigem"] := AllTrim((cAlias)->D1_SERIORI) // SD1.D1_SERIORI -> notas_entrada_itens.serieOrigem
				oItem["itemOrigem"]  := Val((cAlias)->D1_ITEMORI)     // SD1.D1_ITEMORI -> notas_entrada_itens.itemOrigem
			EndIf

			// Classificacao do item (fase 4, 12/12/2026). TES vazia vai Nil: e o
			// que marca a pre-nota na plataforma.
			If lItTes
				If Empty((cAlias)->D1_TES)
					oItem["tes"] := Nil
				Else
					oItem["tes"] := AllTrim((cAlias)->D1_TES) // SD1.D1_TES -> notas_entrada_itens.tes
				EndIf
			EndIf
			If lItCc
				If Empty((cAlias)->D1_CC)
					oItem["centroCusto"] := Nil
				Else
					oItem["centroCusto"] := AllTrim((cAlias)->D1_CC) // SD1.D1_CC -> notas_entrada_itens.centroCusto
				EndIf
			EndIf
			If lItPed
				If Empty((cAlias)->D1_PEDIDO)
					oItem["pedidoCompra"]     := Nil
					oItem["itemPedidoCompra"] := Nil
				Else
					oItem["pedidoCompra"]     := AllTrim((cAlias)->D1_PEDIDO) // SD1.D1_PEDIDO -> notas_entrada_itens.pedidoCompra
					oItem["itemPedidoCompra"] := AllTrim((cAlias)->D1_ITEMPC) // SD1.D1_ITEMPC -> notas_entrada_itens.itemPedidoCompra
				EndIf
			EndIf

			aAdd(aItens, oItem)
		EndIf

		(cAlias)->(dbSkip())
	End

	// A ultima nota do laco nao tem quem a feche.
	If !Empty(cChvAnt)
		oJson["itens"] := aItens

		If !lSt
			oJson["vlrIcmsSt"] := nStNota
		EndIf

		aAdd(aRet, {cChvAnt, oJson, cVrbAnt})
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJParcSE2
Parcelas do contas a pagar geradas pela nota de entrada - SE2.
@type    Static Function
@author  Ricardo P Sotomayor
@since   14/12/2026
@param   cPrefix, character, F1_PREFIXO da nota
@param   cDupl  , character, F1_DUPL - numero do titulo
@param   cFornec, character, F1_FORNECE
@param   cLoja  , character, F1_LOJA
@return  array, Um JsonObject por parcela; vazio se a nota nao tem titulo
/*/
Static Function BJParcSE2(cPrefix, cDupl, cFornec, cLoja)

	Local aRet   := {}
	Local aArea  := GetArea()
	Local cAlias := ""
	Local cQuery := ""
	Local oStmt  := Nil
	Local oParc  := Nil

	// So o titulo da nota (MVNOTAFIS), como o nfesefaz le as duplicatas da
	// entrada: imposto retido e abatimento sao outros titulos, com outro tipo.
	cQuery := "SELECT E2_PARCELA, E2_VENCTO, E2_VENCREA, E2_VALOR, E2_SALDO, E2_BAIXA, E2_NATUREZ "
	cQuery += "  FROM " + RetSQLName("SE2") + " SE2 "
	cQuery += " WHERE SE2.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SE2.E2_FILIAL  = ? "
	cQuery += "   AND SE2.E2_PREFIXO = ? "
	cQuery += "   AND SE2.E2_NUM     = ? "
	cQuery += "   AND SE2.E2_FORNECE = ? "
	cQuery += "   AND SE2.E2_LOJA    = ? "
	cQuery += "   AND SE2.E2_TIPO    = ? "
	cQuery += " ORDER BY SE2.E2_VENCREA, SE2.E2_PARCELA "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, FWxFilial("SE2"))
	oStmt:SetString(2, cPrefix)
	oStmt:SetString(3, cDupl)
	oStmt:SetString(4, cFornec)
	oStmt:SetString(5, cLoja)
	oStmt:SetString(6, MVNOTAFIS)

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		oParc := JsonObject():New()
		oParc["parcela"]  := AllTrim((cAlias)->E2_PARCELA)   // SE2.E2_PARCELA -> parcelas[].parcela
		oParc["valor"]    := (cAlias)->E2_VALOR              // SE2.E2_VALOR   -> parcelas[].valor
		oParc["saldo"]    := (cAlias)->E2_SALDO              // SE2.E2_SALDO   -> parcelas[].saldo
		oParc["natureza"] := AllTrim((cAlias)->E2_NATUREZ)   // SE2.E2_NATUREZ -> parcelas[].natureza

		If !Empty((cAlias)->E2_VENCTO)
			oParc["vencimento"] := FWDateTo8601(SToD((cAlias)->E2_VENCTO))       // SE2.E2_VENCTO  -> parcelas[].vencimento
		EndIf
		If !Empty((cAlias)->E2_VENCREA)
			oParc["vencimentoReal"] := FWDateTo8601(SToD((cAlias)->E2_VENCREA))  // SE2.E2_VENCREA -> parcelas[].vencimentoReal
		EndIf
		If !Empty((cAlias)->E2_BAIXA)
			oParc["dtBaixa"] := FWDateTo8601(SToD((cAlias)->E2_BAIXA))           // SE2.E2_BAIXA   -> parcelas[].dtBaixa
		EndIf

		aAdd(aRet, oParc)

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	RestArea(aArea)

Return aRet

/*/{Protheus.doc} BJMAPTIT
Titulos a receber - SE1.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, {cChave, oJson, cVerbo}
/*/
User Function BJMAPTIT(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet     := {}
	Local aChave   := {}
	Local aBanco   := {}
	Local cAlias   := ""
	Local cQuery   := ""
	Local cVerbo   := ""
	Local cChvTit  := ""
	Local cAgeTit  := ""
	Local cCtaTit  := ""
	Local cCarTit  := ""
	Local cDacTit  := ""
	Local oStmt    := Nil
	Local oJson    := Nil
	Local nJuros   := 0
	Local nMulta   := 0
	Local nDesc    := 0
	Local nPerTit  := 0
	Local lCodBar  := SE1->(FieldPos("E1_CODBAR"))  > 0
	Local lCodDig  := SE1->(FieldPos("E1_CODDIG"))  > 0
	Local lCtrBol  := SE1->(FieldPos("E1_CTRBOL"))  > 0
	Local lAgeDep  := SE1->(FieldPos("E1_AGEDEP"))  > 0
	Local lConta   := SE1->(FieldPos("E1_CONTA"))   > 0
	Local lDacNos  := SE1->(FieldPos("E1_DACNOSS")) > 0
	Local lMoraDia := SE1->(FieldPos("E1_MORADIA")) > 0
	Local lTxMulta := SE1->(FieldPos("E1_TXMULTA")) > 0
	Local lDescFin := SA1->(FieldPos("A1_DESCFIN")) > 0
	Local cTipos   := ""
	Local aTipos   := {}
	Local cInTip   := ""
	Local cTip     := ""
	Local lTipOk   := .F.
	Local nX       := 0
	Local nY       := 0

	// Beneficiario: e a empresa, igual para todos os titulos do ciclo
	Local cBenNome := AllTrim(SM0->M0_NOMECOM) + " - " + FWxFilial("SE1")
	Local cBenDoc  := Transform(SM0->M0_CGC, PesqPict("SA1", "A1_CGC"))
	Local cBenEnd  := ""

	// Percentuais de juros e multa do boleto, lidos uma vez: GetMV dentro do
	// laco seria uma consulta ao SX6 por titulo. Sao os mesmos parametros que o
	// U_JRBOL e o U_MTBOL usam no BjBoletos.
	Local nPerJrs := GetMV("MV_RGC_PJUR")
	Local nPerMlt := GetMV("MV_RGC_PMUL")

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

	// Endereco da empresa para a instrucao do boleto: o de cobranca quando existe,
	// o de entrega como alternativa.
	If SM0->(FieldPos("M0_ENDCOB")) > 0 .And. !Empty(SM0->M0_ENDCOB)
		cBenEnd := AllTrim(SM0->M0_ENDCOB)
	ElseIf SM0->(FieldPos("M0_ENDENT")) > 0
		cBenEnd := AllTrim(SM0->M0_ENDENT)
	EndIf

	If SM0->(FieldPos("M0_BAIRCOB")) > 0 .And. !Empty(SM0->M0_BAIRCOB)
		cBenEnd += " - " + AllTrim(SM0->M0_BAIRCOB)
	EndIf

	If SM0->(FieldPos("M0_CIDCOB")) > 0 .And. !Empty(SM0->M0_CIDCOB)
		cBenEnd += " - " + AllTrim(SM0->M0_CIDCOB)
	EndIf

	If SM0->(FieldPos("M0_ESTCOB")) > 0 .And. !Empty(SM0->M0_ESTCOB)
		cBenEnd += "/" + AllTrim(SM0->M0_ESTCOB)
	EndIf

	If SM0->(FieldPos("M0_CEPCOB")) > 0 .And. !Empty(SM0->M0_CEPCOB)
		cBenEnd += " - CEP " + AllTrim(SM0->M0_CEPCOB)
	EndIf

	cBenEnd := Left(AllTrim(cBenEnd), 200)

	cQuery := "SELECT E1_FILIAL, E1_PREFIXO, E1_NUM, E1_PARCELA, E1_TIPO, SE1.D_E_L_E_T_ AS DELETADO, "
	cQuery += "       E1_CLIENTE, E1_LOJA, E1_VEND1, E1_EMISSAO, E1_VENCTO, E1_VENCREA, "
	cQuery += "       E1_VALOR, E1_SALDO, E1_ACRESC, E1_DECRESC, E1_BAIXA, "
	cQuery += "       E1_FORPGT, E1_NUMBCO, E1_PORTADO, E1_HIST, E1_VALJUR "

	If lCodBar
		cQuery += ", E1_CODBAR "
	EndIf
	If lCodDig
		cQuery += ", E1_CODDIG "
	EndIf
	If lCtrBol
		cQuery += ", E1_CTRBOL "
	EndIf
	If lAgeDep
		cQuery += ", E1_AGEDEP "
	EndIf
	If lConta
		cQuery += ", E1_CONTA "
	EndIf
	If lDacNos
		cQuery += ", E1_DACNOSS "
	EndIf
	If lMoraDia
		cQuery += ", E1_MORADIA "
	EndIf
	If lTxMulta
		cQuery += ", E1_TXMULTA "
	EndIf

	// O desconto financeiro do boleto e percentual do cliente, nao do titulo.
	// LEFT JOIN para o titulo sem cliente na SA1 nao sumir da varredura.
	If lDescFin
		cQuery += ", SA1.A1_DESCFIN "
	EndIf

	cQuery += "  FROM " + RetSQLName("SE1") + " SE1 "

	If lDescFin
		cQuery += "  LEFT JOIN " + RetSQLName("SA1") + " SA1 "
		cQuery += "    ON SA1.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SA1.A1_FILIAL  = '" + FWxFilial("SA1") + "' "
		cQuery += "   AND SA1.A1_COD     = SE1.E1_CLIENTE "
		cQuery += "   AND SA1.A1_LOJA    = SE1.E1_LOJA "
	EndIf

	cQuery += " WHERE ? = ' ' "
	cQuery += "   AND SE1.E1_FILIAL = ? "

	// Carga inicial (sem marca e sem chave): o excluido nunca chegou a
	// plataforma, entao nao vira DELETE. Com "Envia deletados? = Nao" o
	// filtro vale em qualquer coleta: linha excluida nem sai da origem.
	If !lEnvDel .Or. (Empty(cMarca) .And. Empty(cChave))
		cQuery += "   AND SE1.D_E_L_E_T_ = ' ' "
	Else
		// Linha excluida so vira DELETE se a chave nao tiver outra linha ativa -
		// mesma regra da nota de saida (BJMAPNFS): titulo excluido e gerado de
		// novo com o mesmo prefixo, numero, parcela e tipo.
		cQuery += "   AND (SE1.D_E_L_E_T_ = ' ' OR NOT EXISTS (SELECT 1 FROM " + RetSQLName("SE1") + " ATV "
		cQuery += "        WHERE ATV.D_E_L_E_T_ = ' ' AND ATV.E1_FILIAL = SE1.E1_FILIAL AND ATV.E1_PREFIXO = SE1.E1_PREFIXO "
		cQuery += "          AND ATV.E1_NUM = SE1.E1_NUM AND ATV.E1_PARCELA = SE1.E1_PARCELA AND ATV.E1_TIPO = SE1.E1_TIPO)) "
	EndIf

	// So os tipos de titulo que a plataforma usa (MV_BJAPI17, ex.: "NF,DP,BOL")
	// - decisao do usuario em 26/09/2026: retencao (IR-, PI-, CF-, CS-...),
	// abatimento (AB-) e afins nao sao cobranca do cliente. Lista do que VAI, e
	// nao do que fica: um tipo novo criado no Protheus fica de fora ate alguem
	// incluir, em vez de aparecer na cobranca. Vazio, todos. Cada tipo passa
	// por validacao (letras, numeros e "-") antes do IN, porque vai como literal.
	cTipos := AllTrim(GetMV("MV_BJAPI17"))

	If !Empty(cTipos)
		aTipos := StrTokArr2(cTipos, ",", .F.)
		cInTip := ""

		For nX := 1 To Len(aTipos)
			cTip   := AllTrim(aTipos[nX])
			lTipOk := !Empty(cTip)

			For nY := 1 To Len(cTip)
				If !(IsDigit(SubStr(cTip, nY, 1)) .Or. IsAlpha(SubStr(cTip, nY, 1)) .Or. SubStr(cTip, nY, 1) == "-")
					lTipOk := .F.
				EndIf
			Next nY

			If lTipOk
				cInTip += Iif(Empty(cInTip), "", ", ") + "'" + PadR(cTip, TamSX3("E1_TIPO")[1]) + "'"
			Else
				FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "MV_BJAPI17: tipo '" + cTip + "' ignorado (so letras, numeros e -).", 0, 0, {})
			EndIf
		Next nX

		If Empty(cInTip)
			ConOut("[BJPLA] BJMAPTIT - MV_BJAPI17 = '" + cTipos + "' sem nenhum tipo valido - titulos nao coletados")
			Return {}
		EndIf

		cQuery += "   AND SE1.E1_TIPO IN (" + cInTip + ") "
	EndIf

	If !Empty(cChave)
		// cChave e a chave de integracao: filial-prefixo-numero-parcela-tipo. Filtra pelo
		// numero, que e a parte 3 e nunca vem vazio; parcelas e tipos do mesmo
		// numero sobem juntos, cada um com a sua chave.
		cQuery += "   AND SE1.E1_NUM = ? "
	EndIf

	If !Empty(cMarca) .And. Empty(cChave)
		cQuery += "   AND SE1.S_T_A_M_P_ >= '" + cMarca + "' "
	EndIf

	If !Empty(cMarcaFim) .And. Empty(cChave)
		cQuery += "   AND SE1.S_T_A_M_P_ <= '" + cMarcaFim + "' "
	EndIf

	cQuery += " ORDER BY SE1.R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, " ")
	oStmt:SetString(2, FWxFilial("SE1"))

	If !Empty(cChave)
		aChave := U_BJPARTES(AllTrim(cChave))

		If Len(aChave) >= 3
			oStmt:SetString(3, PadR(aChave[3], TamSX3("E1_NUM")[1]))
		Else
			oStmt:SetString(3, PadR(cChave, TamSX3("E1_NUM")[1]))
		EndIf
	EndIf

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())

		// Chave de identidade do titulo: a chave natural da SE1, com a filial na
		// frente. O mesmo numero gera parcelas A, B, C, e o tipo separa NF de NCC,
		// RA e os demais.
		cChvTit := (cAlias)->E1_FILIAL  + "-" + ;
		           (cAlias)->E1_PREFIXO + "-" + ;
		           (cAlias)->E1_NUM     + "-" + ;
		           (cAlias)->E1_PARCELA + "-" + ;
		           (cAlias)->E1_TIPO

		oJson := JsonObject():New()
		oJson["chave"]          := cChvTit
		oJson["codigoErp"]      := AllTrim((cAlias)->E1_NUM)
		oJson["numero"]         := AllTrim((cAlias)->E1_NUM)
		oJson["clienteChave"]   := FWxFilial("SA1") + "-" + (cAlias)->E1_CLIENTE + "-" + (cAlias)->E1_LOJA
		oJson["vendedorChave"]  := FWxFilial("SA3") + "-" + (cAlias)->E1_VEND1
		oJson["valor"]          := (cAlias)->E1_VALOR
		oJson["saldo"]          := (cAlias)->E1_SALDO
		oJson["acrescimo"]      := (cAlias)->E1_ACRESC
		oJson["decrescimo"]     := (cAlias)->E1_DECRESC
		oJson["ativo"]          := .T.

		oJson["prefixo"]   := IIf(Empty((cAlias)->E1_PREFIXO), Nil, AllTrim((cAlias)->E1_PREFIXO))
		oJson["parcela"]   := IIf(Empty((cAlias)->E1_PARCELA), Nil, AllTrim((cAlias)->E1_PARCELA))
		oJson["tipo"]      := IIf(Empty((cAlias)->E1_TIPO), Nil, AllTrim((cAlias)->E1_TIPO))
		oJson["formaPgto"] := IIf(Empty((cAlias)->E1_FORPGT), Nil, AllTrim((cAlias)->E1_FORPGT))
		oJson["historico"] := IIf(Empty((cAlias)->E1_HIST), Nil, AllTrim((cAlias)->E1_HIST))

		oJson["emissao"]        := Nil
		oJson["vencimento"]     := Nil
		oJson["vencimentoReal"] := Nil
		oJson["dtBaixa"]        := Nil
		If !Empty((cAlias)->E1_EMISSAO)
			oJson["emissao"] := FWDateTo8601(SToD((cAlias)->E1_EMISSAO))
		EndIf
		If !Empty((cAlias)->E1_VENCTO)
			oJson["vencimento"] := FWDateTo8601(SToD((cAlias)->E1_VENCTO))
		EndIf
		If !Empty((cAlias)->E1_VENCREA)
			oJson["vencimentoReal"] := FWDateTo8601(SToD((cAlias)->E1_VENCREA))
		EndIf
		If !Empty((cAlias)->E1_BAIXA)
			oJson["dtBaixa"] := FWDateTo8601(SToD((cAlias)->E1_BAIXA))
		EndIf

		// ---- Cobranca bancaria ----
		// Nosso numero com 11 digitos, zero-preenchido, que e o que o Ret_cBarra
		// faz antes de montar o codigo de barras. Enviar E1_NUMBCO cru mandaria
		// "1160" onde o banco registrou "00000001160", e a plataforma nao
		// reconheceria o boleto. Titulo sem numero registrado vai nulo: sem ele
		// nao ha 2a via.
		If Val(AllTrim((cAlias)->E1_NUMBCO)) > 0
			oJson["nossoNumero"] := StrZero(Val(AllTrim((cAlias)->E1_NUMBCO)), 11)
		Else
			oJson["nossoNumero"] := Nil
		EndIf

		// Carteira do boleto, nao a carteira de cobranca do Protheus. E1_CTRBOL
		// guarda a primeira ("09" nesta base, gravado pelo BjBoletos); E1_CARTEIR
		// guarda a segunda, que e outra coisa e nao serve ao contrato.
		If lCtrBol
			oJson["carteira"] := IIf(Empty((cAlias)->E1_CTRBOL), Nil, AllTrim((cAlias)->E1_CTRBOL))
		Else
			oJson["carteira"] := Nil
		EndIf

		If lCodBar
			oJson["codigoBarras"] := IIf(Empty((cAlias)->E1_CODBAR), Nil, AllTrim((cAlias)->E1_CODBAR))
		Else
			oJson["codigoBarras"] := Nil
		EndIf

		// Linha digitavel: a do titulo, quando o campo existir. Deriva-la do codigo
		// de barras seria recalcular o que o banco ja registrou.
		If lCodDig
			oJson["linhaDigitavel"] := IIf(Empty((cAlias)->E1_CODDIG), Nil, AllTrim((cAlias)->E1_CODDIG))
		Else
			oJson["linhaDigitavel"] := Nil
		EndIf

		cAgeTit := ""
		cCtaTit := ""
		cCarTit := ""
		cDacTit := ""

		If lAgeDep
			cAgeTit := (cAlias)->E1_AGEDEP
		EndIf
		If lConta
			cCtaTit := (cAlias)->E1_CONTA
		EndIf
		If lCtrBol
			cCarTit := (cAlias)->E1_CTRBOL
		EndIf
		If lDacNos
			cDacTit := (cAlias)->E1_DACNOSS
		EndIf

		oJson["contaBancariaDescricao"] := BJContaTit((cAlias)->E1_PORTADO, cAgeTit, cCtaTit, cCarTit)

		nJuros := 0
		nMulta := 0
		nDesc  := 0

		If Empty(cCarTit)

			// Titulo sem carteira nao tem boleto: dinheiro, deposito, PIX
			oJson["banco"]                  := Nil
			oJson["bancoNome"]              := Nil
			oJson["bancoCodigoCompensacao"] := Nil
			oJson["agencia"]                := Nil
			oJson["agenciaDv"]              := Nil
			oJson["conta"]                  := Nil
			oJson["contaDv"]                := Nil
			oJson["beneficiarioNome"]       := Nil
			oJson["beneficiarioDocumento"]  := Nil
			oJson["beneficiarioEndereco"]   := Nil
			oJson["localPagamento"]         := Nil
			oJson["aceite"]                 := Nil
			oJson["especieDocumento"]       := Nil
			oJson["nossoNumeroDac"]         := Nil
			oJson["jurosValorDia"]          := Nil
			oJson["multaValor"]             := Nil
			oJson["descontoValor"]          := Nil
			oJson["instrucoes"]             := Nil

		Else

			// A plataforma nao tem cadastro de conta de cobranca a consultar: banco,
			// agencia, conta, digitos, beneficiario e o texto fixo do leiaute saem
			// daqui junto com o titulo. Repete em cada registro, e em troca o boleto
			// nunca sai com a conta de um cadastro desatualizado - quem registrou o
			// boleto no banco foi o ERP, e e a informacao dele que vale.
			aBanco := BJDadosSA6((cAlias)->E1_PORTADO, cAgeTit, cCtaTit)

			oJson["banco"]                  := IIf(Empty(aBanco[1]), Nil, AllTrim(aBanco[1]))
			oJson["bancoNome"]              := IIf(Empty(aBanco[2]), Nil, AllTrim(aBanco[2]))
			oJson["bancoCodigoCompensacao"] := IIf(Empty(BJCodComp(aBanco[1])), Nil, AllTrim(BJCodComp(aBanco[1])))
			oJson["agencia"]                := IIf(Empty(aBanco[3]), Nil, AllTrim(aBanco[3]))
			oJson["agenciaDv"]              := IIf(Empty(aBanco[4]), Nil, AllTrim(aBanco[4]))
			oJson["conta"]                  := IIf(Empty(aBanco[5]), Nil, AllTrim(aBanco[5]))
			oJson["contaDv"]                := IIf(Empty(aBanco[6]), Nil, AllTrim(aBanco[6]))
			oJson["beneficiarioNome"]       := IIf(Empty(cBenNome), Nil, AllTrim(cBenNome))
			oJson["beneficiarioDocumento"]  := IIf(Empty(cBenDoc), Nil, AllTrim(cBenDoc))
			oJson["beneficiarioEndereco"]   := IIf(Empty(cBenEnd), Nil, AllTrim(cBenEnd))

			oJson["localPagamento"]   := "Pagavel preferencialmente em qualquer Agencia Bradesco"
			oJson["aceite"]           := "Sim"
			oJson["especieDocumento"] := "DM"

			// Juros: o valor que o BjBoletos gravou ao imprimir (E1_VALJUR, ou
			// E1_MORADIA que recebe o mesmo conteudo). E o numero que esta no boleto
			// na mao do cliente; recalcular agora daria outro se o parametro tiver
			// mudado desde a impressao.
			nJuros := (cAlias)->E1_VALJUR

			If nJuros <= 0 .And. lMoraDia
				nJuros := (cAlias)->E1_MORADIA
			EndIf

			If nJuros <= 0
				nJuros := Round(((cAlias)->E1_SALDO * nPerJrs) / 10, 2)
			EndIf

			// Multa: o BjBoletos guarda so o percentual (E1_TXMULTA), nao o valor. O
			// percentual do titulo vale mais que o do parametro, pelo mesmo motivo -
			// foi o vigente quando o boleto saiu.
			//
			// **Nao use E1_PORCJUR aqui.** O nome diz percentual de juros, mas o
			// BjBoletos grava nele o percentual de *multa*, o mesmo que vai para
			// E1_TXMULTA. Percentual de juros nao existe gravado na SE1: o
			// MV_RGC_PJUR so vive dentro do U_JRBOL, e e por isso que o calculo
			// alternativo dos juros, acima, le o parametro.
			nPerTit := nPerMlt

			If lTxMulta .And. (cAlias)->E1_TXMULTA > 0
				nPerTit := (cAlias)->E1_TXMULTA
			EndIf

			nMulta := Round((cAlias)->E1_SALDO * nPerTit, 2)

			// Desconto financeiro do cliente (A1_DESCFIN), como em U_DESFIN
			If lDescFin
				nDesc := Round(((cAlias)->E1_SALDO * (cAlias)->A1_DESCFIN) / 100, 2)
			EndIf

			oJson["nossoNumeroDac"] := BJDacNosso(cCarTit, (cAlias)->E1_NUMBCO, cDacTit)
			oJson["jurosValorDia"]  := nJuros
			oJson["multaValor"]     := nMulta
			oJson["descontoValor"]  := nDesc
			oJson["instrucoes"]     := BJInstrBol(nJuros, nMulta, nDesc)

		EndIf

		cVerbo := "POST"
		If (cAlias)->DELETADO == "*"
			cVerbo := "DELETE"
		EndIf

		aAdd(aRet, {cChvTit, oJson, cVerbo})

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJCodComp
Devolve o codigo de compensacao do banco com o digito, para o cabecalho do boleto.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cBanco, character, Codigo do banco (E1_PORTADO / A6_COD)
@return  character, Codigo de compensacao com o digito. Ex.: "237-2"
/*/
Static Function BJCodComp(cBanco)

	Local aTabela := {}
	Local nPos    := 0

	Default cBanco := ""

	cBanco := StrZero(Val(AllTrim(cValToChar(cBanco))), 3)

	If Val(cBanco) == 0
		Return ""
	EndIf

	//            Banco  Digito
	aAdd(aTabela, {"001", "9"})   // Banco do Brasil
	aAdd(aTabela, {"033", "7"})   // Santander
	aAdd(aTabela, {"041", "8"})   // Banrisul
	aAdd(aTabela, {"077", "9"})   // Inter
	aAdd(aTabela, {"104", "0"})   // Caixa
	aAdd(aTabela, {"237", "2"})   // Bradesco
	aAdd(aTabela, {"341", "7"})   // Itau
	aAdd(aTabela, {"356", "5"})   // Real
	aAdd(aTabela, {"389", "8"})   // Mercantil
	aAdd(aTabela, {"399", "9"})   // HSBC
	aAdd(aTabela, {"422", "7"})   // Safra
	aAdd(aTabela, {"453", "1"})   // Rural
	aAdd(aTabela, {"745", "7"})   // Citibank
	aAdd(aTabela, {"748", "X"})   // Sicredi
	aAdd(aTabela, {"756", "0"})   // Sicoob

	nPos := aScan(aTabela, {|x| x[1] == cBanco})

	If nPos == 0
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Banco " + cBanco + " fora da tabela de codigos de compensacao. " + ;
			"O boleto ira sem o digito no cabecalho.", 0, 0, {})
		Return cBanco
	EndIf

Return cBanco + "-" + aTabela[nPos][2]

/*/{Protheus.doc} BJDadosSA6
Devolve banco, nome, agencia e conta com os digitos separados.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cPortad, character, E1_PORTADO - banco
@param   cAgenci, character, E1_AGEDEP - agencia
@param   cConta , character, E1_CONTA - conta
@return  array, {cBanco, cNomeBco, cAgencia, cDvAge, cConta, cDvCta}
/*/
Static Function BJDadosSA6(cPortad, cAgenci, cConta)

	Local aRet   := {"", "", "", "", "", ""}
	Local aArea  := GetArea()
	Local cChave := ""
	Local cAge   := ""
	Local cCta   := ""
	Local nPos   := 0

	Static aCache := {}

	Default cPortad := ""
	Default cAgenci := ""
	Default cConta  := ""

	cPortad := AllTrim(cValToChar(cPortad))
	cAgenci := AllTrim(cValToChar(cAgenci))
	cConta  := AllTrim(cValToChar(cConta))
	cChave  := cPortad + "|" + cAgenci + "|" + cConta

	nPos := aScan(aCache, {|x| x[1] == cChave})

	If nPos > 0
		RestArea(aArea)
		Return aCache[nPos][2]
	EndIf

	aRet[1] := cPortad
	aRet[3] := cAgenci
	aRet[5] := cConta

	dbSelectArea("SA6")
	SA6->(dbSetOrder(1))

	If SA6->(dbSeek(xFilial("SA6") + PadR(cPortad, TamSX3("A6_COD")[1]) + ;
		PadR(cAgenci, TamSX3("A6_AGENCIA")[1]) + PadR(cConta, TamSX3("A6_NUMCON")[1])))

		aRet[1] := AllTrim(SA6->A6_COD)
		aRet[2] := AllTrim(SA6->A6_NOME)

		// Agencia: o digito proprio quando existe; senao, o ultimo caractere
		cAge := AllTrim(SA6->A6_AGENCIA)

		If !Empty(AllTrim(SA6->A6_DVAGE))
			aRet[3] := cAge
			aRet[4] := AllTrim(SA6->A6_DVAGE)
		ElseIf Len(cAge) > 1
			aRet[3] := SubStr(cAge, 1, Len(cAge) - 1)
			aRet[4] := Right(cAge, 1)
		Else
			aRet[3] := cAge
		EndIf

		// Conta: pode vir "0630524-5", ou com o digito em A6_DVCTA, ou colado
		cCta := AllTrim(SA6->A6_NUMCON)

		If "-" $ cCta .And. Empty(AllTrim(SA6->A6_DVCTA))
			aRet[5] := StrTran(SubStr(cCta, 1, RAt("-", cCta) - 1), "-", "")
			aRet[6] := SubStr(cCta, RAt("-", cCta) + 1, 1)
		ElseIf !Empty(AllTrim(SA6->A6_DVCTA))
			aRet[5] := cCta
			aRet[6] := AllTrim(SA6->A6_DVCTA)
		ElseIf Len(cCta) > 1
			aRet[5] := SubStr(cCta, 1, Len(cCta) - 1)
			aRet[6] := Right(cCta, 1)
		Else
			aRet[5] := cCta
		EndIf

	Else
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Conta " + cChave + " nao encontrada na SA6. " + ;
			"O boleto ira sem o nome do banco e sem os digitos de agencia e conta.", 0, 0, {})
	EndIf

	aAdd(aCache, {cChave, aRet})

	RestArea(aArea)

Return aRet

/*/{Protheus.doc} BJDacNosso
Devolve o digito verificador do nosso numero.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cCartei, character, E1_CTRBOL - carteira do boleto
@param   cNumBco, character, E1_NUMBCO - nosso numero
@param   cDacSE1, character, E1_DACNOSS, quando o campo existir
@return  variant, Digito verificador, ou Nil quando nao ha como determinar
/*/
Static Function BJDacNosso(cCartei, cNumBco, cDacSE1)

	Local cRet := ""

	Default cCartei := ""
	Default cNumBco := ""
	Default cDacSE1 := ""

	cRet := AllTrim(cValToChar(cDacSE1))

	If !Empty(cRet)
		Return Left(cRet, 2)
	EndIf

	If Empty(AllTrim(cValToChar(cNumBco))) .Or. Empty(AllTrim(cValToChar(cCartei)))
		Return Nil
	EndIf

	// A funcao mora no fonte do boleto; ambiente sem ela devolve Nil e a
	// plataforma recalcula pelo seu proprio modulo 11.
	If !FindFunction("U_DACBRA")
		Return Nil
	EndIf

	cRet := AllTrim(cValToChar(U_DACBRA("237", cNumBco, AllTrim(cValToChar(cCartei)))))

	If Empty(cRet)
		Return Nil
	EndIf

Return Left(cRet, 2)

/*/{Protheus.doc} BJInstrBol
Monta as instrucoes ao caixa especificas deste titulo.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   nJuros, numeric, Juros por dia de atraso, em reais
@param   nMulta, numeric, Multa por atraso, em reais
@param   nDesc , numeric, Desconto ate o vencimento, em reais
@return  variant, Instrucoes separadas por quebra de linha, ou Nil quando nao ha
/*/
Static Function BJInstrBol(nJuros, nMulta, nDesc)

	Local cRet  := ""
	Local cPict := PesqPict("SE1", "E1_SALDO")

	Default nJuros := 0
	Default nMulta := 0
	Default nDesc  := 0

	If nJuros > 0
		cRet += "Importancia por Dia de Atraso de R$ " + AllTrim(Transform(nJuros, cPict))
	EndIf

	If nMulta > 0
		If !Empty(cRet)
			cRet += CRLF
		EndIf
		cRet += "Apos Vencimento Cobrar Multa de R$ " + AllTrim(Transform(nMulta, cPict))
	EndIf

	If nDesc > 0
		If !Empty(cRet)
			cRet += CRLF
		EndIf
		cRet += "Conceder Desconto de R$ " + AllTrim(Transform(nDesc, cPict)) + " ate o vencimento."
	EndIf

	If Empty(cRet)
		Return Nil
	EndIf

Return Left(cRet, 1000)

/*/{Protheus.doc} BJContaTit
Identifica a conta de cobranca do titulo: banco/agencia/conta/carteira.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cPortad, character, E1_PORTADO - codigo do banco
@param   cAgenci, character, E1_AGEDEP - agencia
@param   cConta , character, E1_CONTA - conta corrente
@param   cCartei, character, E1_CTRBOL - carteira do boleto
@return  variant, Identificacao da conta, ou Nil quando nao ha cobranca bancaria
/*/
Static Function BJContaTit(cPortad, cAgenci, cConta, cCartei)

	Local cRet := ""

	Default cPortad := ""
	Default cAgenci := ""
	Default cConta  := ""
	Default cCartei := ""

	cPortad := AllTrim(cValToChar(cPortad))
	cAgenci := AllTrim(cValToChar(cAgenci))
	cConta  := AllTrim(cValToChar(cConta))
	cCartei := AllTrim(cValToChar(cCartei))

	If Empty(cPortad)
		Return Nil
	EndIf

	cRet := cPortad

	If !Empty(cAgenci)
		cRet += "/" + cAgenci
	EndIf

	If !Empty(cConta)
		cRet += "/" + cConta
	EndIf

	If !Empty(cCartei)
		cRet += "/" + cCartei
	EndIf

	// O contrato limita a 80 caracteres
Return Left(cRet, 80)

/*/{Protheus.doc} BJMAPOBJ
Objetivos de venda - sem origem no ERP.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cMarca, character, Marca d'agua UTC
@param   cChave, character, Chave de integracao a reprocessar
@return  array, Vazio enquanto nao houver origem definida
/*/
User Function BJMAPOBJ(cMarca, cChave, cMarcaFim, lEnvDel)

	Local aRet := {}

	Default cMarca    := ""
	Default cChave    := ""
	Default cMarcaFim := ""
	Default lEnvDel   := .T.

Return aRet
