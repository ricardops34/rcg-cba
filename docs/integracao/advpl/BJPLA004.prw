#include "totvs.ch"

// Sentido e status da mensagem, entidades e rotas da entrada sao escritos como
// literal no ponto de uso, com o comentario na frente:
//
//    ZZ_TIPO     "E" entrada (plataforma -> ERP)
//    ZZ_STATUS   "1" pendente   "2" executada   "3" erro
//
//    Entidades:  "orcamentos-pendentes"   "clientes-alteracoes"   "produtos-pesos"
//    Rotas:      /integracao/orcamentos/pendentes   /integracao/clientes/alteracoes

/*/{Protheus.doc} BJPLA004
Envio da fila para a Plataforma BJ e gravacao no ERP do que chega dela.
@type    function
@author  Ricardo P Sotomayor
@since   01/09/2026
/*/

// ===========================================================================
// ORCAMENTOS DA PLATAFORMA
// ===========================================================================

/*/{Protheus.doc} BJRETORNO
Le as pendencias da plataforma, aplica no ERP e atualiza o status la.
O ciclo do orcamento e o mais critico da integracao, nos dois sentidos
(README, Prioridade dos dados). Por isso a ordem e: orcamentos, alteracoes
de cliente, e de novo orcamentos - o que chegou enquanto as alteracoes eram
aplicadas sai neste ciclo, nao no proximo.
Um lote (SZY) por pagina de orcamentos e um para as alteracoes, em vez de um
lote so para a execucao inteira. Ver
docs/planos/2026-09-26-filas-prioridade-integracao.md.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@return  array, {nLidos, nAplicados, nIgnorados, nErros}
@example aTot := U_BJRETORNO()
/*/
User Function BJRETORNO(aJob)

	Local aTotal    := {0, 0, 0, 0}
	Local aAntes    := {}
	Local aVistos   := {}
	Local aErros    := {}
	Local cLote     := ""
	Local nCiclo    := 0
	Local cTrava    := ""
	Local nSeg      := Seconds()

	// O Schedule e o disparo da coleta (StartJob, BJLibera no BJPLA003) passam
	// {empresa, filial} no primeiro parametro. Antes ele era ignorado e o
	// ambiente abria sempre em 01/01.
	If ValType(aJob) == "A" .And. Len(aJob) >= 2
		U_BJAMBIENTE(aJob[1], aJob[2])
	EndIf

	// Primeira linha de toda rotina agendavel. Agendamento cadastrado como Job
	// e lancado pelo agente do Schedule via WFLAUNCHER, SEM ambiente: cFilAnt
	// nem existe, e a proxima leitura de parametro cai em "CFILANT".
	U_BJAMBIENTE()

	If !AllTrim(Upper(GetMV("MV_BJAPI03"))) == "S"
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Integracao BJ desabilitada (MV_BJAPI03). Nada a receber.", 0, 0, {})
		Return aTotal
	EndIf

	// Um retorno por vez, venha do agendamento ou do monitor.
	cTrava := "BJPLA_RETORNO"

	If !LockByName(cTrava, .T., .F.)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Retorno ja em andamento. Chamada ignorada.", 0, 0, {})
		ConOut("[BJPLA] U_BJRETORNO ignorado - ja ha um retorno em andamento (trava BJPLA_RETORNO)")
		Return aTotal
	EndIf

	// 0. Primeiro os orcamentos que ja falharam numa execucao anterior e
	// continuam pendentes la (decisao do usuario, 26/09/2026: recomeca pelos
	// com erro, depois os nao processados).
	aErros := BJOrcErro()

	If Len(aErros) > 0
		BJLeOrcam(@aTotal, aVistos, aErros)
	EndIf

	// 1. Orcamentos aprovados: um lote por pagina (BJLeOrcam abre e fecha).
	BJLeOrcam(@aTotal, aVistos, {})

	// 2. Alteracoes de cliente, no lote delas. A SZY nao tem campo de
	// entidade; quem identifica cada mensagem e o ZZ_ENTID no detalhe (SZZ).
	aAntes := aClone(aTotal)
	cLote  := U_BJABRELT(98)
	BJLeAltCli(@aTotal, cLote)
	BJFechaRet(cLote, aTotal, aAntes)

	// 2a. Fornecedores cadastrados na Central de Notas (12/12/2026): o ERP
	// inclui na SA2 e devolve a chave. Antes das amarracoes, que esperam o
	// fornecedor ter codigo para seguir para a SA5.
	aAntes := aClone(aTotal)
	cLote  := U_BJABRELT(98)
	BJLeForn(@aTotal, cLote)
	BJFechaRet(cLote, aTotal, aAntes)

	// 2b. Amarracoes produto x fornecedor (SA5) e produto x cliente (SA7)
	// feitas ou alteradas na tela (Central de Notas, 10/12/2026).
	aAntes := aClone(aTotal)
	cLote  := U_BJABRELT(98)
	BJLeAmarr(@aTotal, cLote, "fornecedor")
	BJLeAmarr(@aTotal, cLote, "cliente")
	BJFechaRet(cLote, aTotal, aAntes)

	// 2c. NF-e e CT-e enviados pela Central de Notas para o importador de XML
	// (SDS/SDT, 13/12/2026). Depois do fornecedor e das amarracoes, que a
	// gravacao dos itens usa.
	aAntes := aClone(aTotal)
	cLote  := U_BJABRELT(98)
	BJLeDocs(@aTotal, cLote)
	BJFechaRet(cLote, aTotal, aAntes)

	// 2d. Peso bruto de produto calculado do CT-e ou digitado na plataforma
	// (16/12/2026). Por ultimo entre os cadastros: nada depende dele.
	aAntes := aClone(aTotal)
	cLote  := U_BJABRELT(98)
	BJLePeso(@aTotal, cLote)
	BJFechaRet(cLote, aTotal, aAntes)

	// 3. Orcamento que chegou durante as alteracoes. Ate tres voltas: aVistos
	// impede tratar de novo, nesta execucao, o orcamento que ja falhou - ele
	// volta no proximo ciclo.
	For nCiclo := 1 To 3
		If BJLeOrcam(@aTotal, aVistos, {}) == 0
			Exit
		EndIf
	Next nCiclo

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Retorno concluido - lidos: " + cValToChar(aTotal[1]) + ;
		" aplicados: " + cValToChar(aTotal[2]) + ;
		" ignorados: " + cValToChar(aTotal[3]) + ;
		" erros: " + cValToChar(aTotal[4]) + " em " + cValToChar(Round(Seconds() - nSeg, 2)) + "s", 0, 0, {})

	If aTotal[1] > 0 .Or. aTotal[4] > 0
		ConOut("[BJPLA] U_BJRETORNO - lidos: " + cValToChar(aTotal[1]) + " aplicados: " + cValToChar(aTotal[2]) + ;
			" ignorados: " + cValToChar(aTotal[3]) + " erros: " + cValToChar(aTotal[4]) + ;
			" em " + cValToChar(Round(Seconds() - nSeg, 0)) + "s")
	EndIf

	// Fim da execucao: a plataforma registra a ultima comunicacao do ERP
	U_BJCOMUNICA("retorno")

	UnLockByName(cTrava, .T., .F.)

Return aTotal

/*/{Protheus.doc} BJLeOrcam
Le a fila de orcamentos pendentes da plataforma e trata um a um, um lote por
pagina.
Orcamento tratado sai da lista de pendentes, entao a leitura volta a pagina 1
enquanto ela trouxer orcamento novo: pedir a pagina 2 depois de tratar a 1
pulava os 100 seguintes, que so saiam no ciclo seguinte. So avanca de pagina
quando a pagina inteira ja foi tentada nesta execucao (aVistos) - sao os que
falharam e continuam pendentes la.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   aTotal , array, [Referencia] Totalizadores
@param   aVistos, array, [Referencia] Ids ja tentados nesta execucao
@param   aSo    , array, So estes ids (os que ja falharam antes - BJOrcErro). Vazio, todos
@return  numeric, Quantos orcamentos novos foram tratados
/*/
Static Function BJLeOrcam(aTotal, aVistos, aSo)

	Local cRota  := ""
	Local cResp  := ""
	Local cErro  := ""
	Local cLote  := ""
	Local cId    := ""
	Local nHttp  := 0
	Local nPage  := 1
	Local nNovos := 0
	Local nPag   := 0
	Local nVolta := 0
	Local nX     := 0
	Local oJson  := Nil
	Local aDados := {}
	Local aAntes := {}

	// Teto de voltas: protege contra uma lista que nunca esvazie
	While nVolta < 50

		nVolta += 1

		cRota := "/integracao/orcamentos/pendentes" + "?pageSize=100&page=" + cValToChar(nPage)

		If !U_BJHTTP("GET", cRota, "", @cResp, @nHttp, @cErro)
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar orcamentos pendentes: " + cErro, 0, 0, {})
			ConOut("[BJPLA] U_BJRETORNO - falha ao listar orcamentos pendentes (HTTP " + cValToChar(nHttp) + "): " + cErro)
			aTotal[4] += 1
			Exit
		EndIf

		oJson := JsonObject():New()

		If oJson:FromJson(cResp) != Nil
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar orcamentos pendentes.", 0, 0, {})
			aTotal[4] += 1
			Exit
		EndIf

		aDados := oJson:GetJsonObject("data")

		If ValType(aDados) != "A" .Or. Len(aDados) == 0
			Exit
		EndIf

		// O lote so abre se a pagina trouxer orcamento novo
		cLote  := ""
		nPag   := 0
		aAntes := aClone(aTotal)

		For nX := 1 To Len(aDados)

			cId := cValToChar(aDados[nX]:GetJsonObject("id"))

			// Rodada dos que ja falharam: o resto fica para a rodada normal, sem
			// entrar em aVistos.
			If Len(aSo) > 0 .And. aScan(aSo, {|c| c == cId}) == 0
				Loop
			EndIf

			If aScan(aVistos, {|c| c == cId}) > 0
				Loop
			EndIf

			aAdd(aVistos, cId)

			If Empty(cLote)
				cLote := U_BJABRELT(99)
			EndIf

			aTotal[1] += 1
			nPag      += 1
			BJTrataOrc(aDados[nX], @aTotal, cLote)

		Next nX

		If !Empty(cLote)
			BJFechaRet(cLote, aTotal, aAntes)
		EndIf

		nNovos += nPag

		// Pagina incompleta e a ultima
		If Len(aDados) < 100
			Exit
		EndIf

		// Pagina so de orcamentos ja tentados: avanca. Com novos, os tratados
		// sairam da lista e a mesma pagina agora traz os seguintes.
		If nPag == 0
			nPage += 1
		EndIf

		oJson := Nil

	End

Return nNovos

/*/{Protheus.doc} BJOrcErro
Ids dos orcamentos que falharam numa execucao anterior e ainda nao foram
aplicados: a mensagem de entrada deles ficou com erro ("3") e nao ha outra da
mesma chave executada ("2") depois. O retorno comeca por eles.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@return  array, Ids da plataforma (ZZ_CHVORI)
/*/
Static Function BJOrcErro()

	Local aRet   := {}
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	cQuery := "SELECT DISTINCT SZZ.ZZ_CHVORI "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_TIPO    = 'E' "
	cQuery += "   AND SZZ.ZZ_ENTID   = ? "
	cQuery += "   AND SZZ.ZZ_STATUS  = '3' "
	cQuery += "   AND NOT EXISTS (SELECT 1 "
	cQuery += "                     FROM " + RetSqlName("SZZ") + " OK "
	cQuery += "                    WHERE OK.D_E_L_E_T_ = ' ' "
	cQuery += "                      AND OK.ZZ_FILIAL  = SZZ.ZZ_FILIAL "
	cQuery += "                      AND OK.ZZ_TIPO    = 'E' "
	cQuery += "                      AND OK.ZZ_ENTID   = SZZ.ZZ_ENTID "
	cQuery += "                      AND OK.ZZ_CHVORI  = SZZ.ZZ_CHVORI "
	cQuery += "                      AND OK.ZZ_STATUS  = '2') "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR("orcamentos-pendentes", TamSX3("ZZ_ENTID")[1]))

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		aAdd(aRet, AllTrim((cAlias)->ZZ_CHVORI))
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJFechaRet
Fecha um lote do retorno com os contadores dele: a diferenca dos totais
entre a abertura e agora. Lote que nao recebeu nada (a lista de alteracoes
de cliente vazia, o caso comum) e apagado - senao cada ciclo do retorno
deixaria um lote vazio na SZY.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@param   cLote , character, ZY_CODIGO do lote
@param   aTotal, array    , Totais agora: {nLidos, nAplicados, nIgnorados, nErros}
@param   aAntes, array    , Totais na abertura do lote
@return  Nil
/*/
Static Function BJFechaRet(cLote, aTotal, aAntes)

	Local aArea  := GetArea()
	Local nLidos := aTotal[1] - aAntes[1]
	Local nAplic := aTotal[2] - aAntes[2]
	Local nErr   := aTotal[4] - aAntes[4]

	dbSelectArea("SZY")
	SZY->(dbSetOrder(1))   // ZY_FILIAL + ZY_CODIGO

	If SZY->(dbSeek(xFilial("SZY") + cLote))

		RecLock("SZY", .F.)

		If nLidos == 0 .And. nErr == 0
			SZY->(dbDelete())
		Else
			SZY->ZY_DTFIM   := Date()
			SZY->ZY_HRFIM   := Time()
			SZY->ZY_QTDLIDO := nLidos
			SZY->ZY_QTDENV  := nAplic
			SZY->ZY_QTDERR  := nErr

			If nErr == 0
				SZY->ZY_STATUS := "2"
			Else
				SZY->ZY_STATUS := "3"
			EndIf
		EndIf

		SZY->(MsUnlock())

	EndIf

	RestArea(aArea)

Return Nil

/*/{Protheus.doc} BJTrataOrc
Trata um orcamento pendente: enfileira, cria o orcamento no ERP e avisa a
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   oOrc   , object   , Orcamento devolvido pela API
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJTrataOrc(oOrc, aTotal, cSeqMae)

	Local cIdPlat  := ""
	Local cSeq     := ""
	Local cNumPed  := ""
	Local cTrava   := ""

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oOrc) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento pendente com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		ConOut("[BJPLA] U_BJRETORNO - orcamento com formato invalido na resposta (ValType " + ValType(oOrc) + "). Ignorado.")
		aTotal[4] += 1
		Return Nil
	EndIf

	cIdPlat := AllTrim(cValToChar(oOrc:GetJsonObject("id")))

	If Empty(cIdPlat)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento pendente sem id na resposta. Registro ignorado.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	// Passo 2, primeira linha de defesa: a fila. Mensagem executada para este id
	// significa que o orcamento ja foi criado num ciclo anterior e o que falhou
	// foi o aviso a plataforma.
	If U_BJACHOU("E", "orcamentos-pendentes", cIdPlat, @cNumPed)

		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento " + cIdPlat + " ja gerou o pedido " + cNumPed + ;
			" num ciclo anterior, mas continua na fila da plataforma. Reenviando so o vinculo.", 0, 0, {})

		If BJVincula(cIdPlat, cNumPed, oOrc)
			aTotal[2] += 1
		Else
			aTotal[4] += 1
		EndIf

		Return Nil
	EndIf

	// Segunda linha de defesa: o pedido guarda o id da plataforma (C5_XIDPLA). Se ele
	// existe, o orcamento ja gerou pedido - mesmo que a SZZ tenha sido limpa - e so o
	// vinculo precisa voltar. Nunca criar um segundo pedido.
	cNumPed := BJPedPorId(cIdPlat)
	If !Empty(cNumPed)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento " + cIdPlat + " ja tem o pedido " + cNumPed + " (C5_XIDPLA). Reenviando so o vinculo.", 0, 0, {})
		If BJVincula(cIdPlat, cNumPed, oOrc)
			aTotal[2] += 1
		Else
			aTotal[4] += 1
		EndIf
		Return Nil
	EndIf

	cTrava := "BJPLA_ORC_" + Upper(AllTrim(cIdPlat))

	// Um processo por orcamento: se a trava estiver tomada, outro processo esta tratando este orcamento.
	If !LockByName(cTrava, .T., .F.)
		aTotal[3] += 1
		Return Nil
	EndIf

	// A mensagem entra na fila com o payload que veio. A partir daqui existe
	// rastro, mesmo que tudo falhe depois.
	cSeq := U_BJENFILA("E", "orcamentos-pendentes", cIdPlat, "GET", oOrc:ToJson(), cSeqMae)

	If Empty(cSeq)
		ConOut("[BJPLA] U_BJRETORNO - orcamento " + cIdPlat + " nao entrou na fila (SZZ).")
		aTotal[4] += 1
		UnLockByName(cTrava, .T., .F.)
		Return Nil
	EndIf

	cNumPed := BJGeraPed(oOrc, cIdPlat, cSeq, cSeqMae)

	If Empty(cNumPed)
		aTotal[4] += 1
		UnLockByName(cTrava, .T., .F.)
		Return Nil
	EndIf

	If BJVincula(cIdPlat, cNumPed, oOrc)
		aTotal[2] += 1
	Else
		// O orcamento existe e a mensagem esta marcada como executada. O vinculo
		// volta a ser tentado no proximo ciclo, pelo caminho do passo 2.
		aTotal[4] += 1
	EndIf

	UnLockByName(cTrava, .T., .F.)

Return Nil

/*/{Protheus.doc} BJPedPorId
Numero do pedido (C5_NUM) que ja foi gerado para o orcamento da plataforma, achado
pelo id gravado no proprio pedido (C5_XIDPLA). Vazio se nao ha pedido, ou se o campo
ainda nao existe na SC5.
@type    Static Function
@author  Ricardo P Sotomayor
@since   19/10/2026
@param   cIdPlat, character, Id interno da plataforma (UUID)
@return  character, C5_NUM, ou vazio
/*/
Static Function BJPedPorId(cIdPlat)

	Local cNum   := ""
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	If SC5->(FieldPos("C5_XIDPLA")) == 0 .Or. Empty(cIdPlat)
		Return cNum
	EndIf

	cQuery := "SELECT TOP 1 SC5.C5_NUM "
	cQuery += "  FROM " + RetSqlName("SC5") + " SC5 "
	cQuery += " WHERE SC5.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SC5.C5_FILIAL  = ? "
	cQuery += "   AND SC5.C5_XIDPLA  = ? "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SC5"))
	oStmt:SetString(2, PadR(AllTrim(cIdPlat), TamSX3("C5_XIDPLA")[1]))

	cAlias := oStmt:OpenAlias()

	If (cAlias)->(!Eof())
		cNum := AllTrim((cAlias)->C5_NUM)
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return cNum

/*/{Protheus.doc} BJGeraPed
Grava o Pedido de Venda (SC5/SC6) do orcamento aprovado na plataforma.
@type    Static Function
@author  Ricardo P Sotomayor
@since   18/09/2026
@param   oOrc   , object   , Orcamento aprovado devolvido pela API
@param   cIdPlat, character, Id interno da plataforma (UUID)
@param   cSeq   , character, Sequencia da mensagem na fila
@param   cSeqMae, character, Lote (ZY_CODIGO) da mensagem
@return  character, C5_NUM do pedido criado, ou vazio quando falhou
/*/
Static Function BJGeraPed(oOrc, cIdPlat, cSeq, cSeqMae)

	Local cNumPed  := ""
	Local aArea    := GetArea()
	Local aCabec   := {}
	Local aItens   := {}
	Local aItJson  := {}
	Local aParte   := {}
	Local cCliente := ""
	Local cLoja    := ""
	Local cVend    := ""
	Local cCond    := ""
	Local cObs     := ""
	Local cSolPor  := ""
	Local cSolMot  := ""
	Local cAutPor  := ""
	Local cAutEm   := ""
	Local cJustDes := ""
	Local cTxtDes  := ""
	Local cPedCli  := ""
	Local cVdInc   := ""
	Local nTamObs  := 0
	Local cChvCli  := ""
	Local cLogErr  := ""
	Local cDtEmis  := ""
	Local dEmissao := CtoD("")
	Local aLinha   := {}
	Local cItem    := StrZero(0, TamSX3("C6_ITEM")[1])
	Local cProd    := ""
	Local cTes     := ""
	Local nQtd     := 0
	Local nPreco   := 0
	Local nX       := 0
	Local nTamLoj  := TamSX3("A1_LOJA")[1]
	Local nSaveSx8 := 0

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	cChvCli := AllTrim(cValToChar(oOrc:GetJsonObject("clienteChave")))
	cVend   := AllTrim(cValToChar(oOrc:GetJsonObject("vendedorChave")))
	cCond   := AllTrim(cValToChar(oOrc:GetJsonObject("condicaoPagamentoChave")))
	cObs    := AllTrim(cValToChar(oOrc:GetJsonObject("observacao")))
	aItJson := oOrc:GetJsonObject("itens")

	// Decisao do usuario (16/11/2026): ordem/pedido de compra do cliente, quando
	// ele exige, e o vendedor de quem incluiu o orcamento em carteira alheia.
	// Os dois chegam null quando nao se aplicam.
	cPedCli := AllTrim(cValToChar(oOrc:GetJsonObject("pedidoCompraCliente")))     // C6_PEDCLI e texto no C5_XOBSVEN
	cVdInc  := AllTrim(cValToChar(oOrc:GetJsonObject("vendedorInclusaoChave")))   // C5_XVDMAX

	// Liberacao do desconto acima do maximo: so vem preenchida quando ha
	// autorizacao vigente. A data/hora ja chega no horario local (dd/mm/aaaa hh:mm).
	// O pedido do vendedor vem vazio quando o superior liberou sem pedido.
	cSolPor  := AllTrim(cValToChar(oOrc:GetJsonObject("descontoSolicitadoPor")))       // nome de quem pediu
	cSolMot  := AllTrim(cValToChar(oOrc:GetJsonObject("descontoSolicitacaoMotivo")))   // por que pediu
	cAutPor  := AllTrim(cValToChar(oOrc:GetJsonObject("descontoAutorizadoPor")))   // nome de quem liberou
	cAutEm   := AllTrim(cValToChar(oOrc:GetJsonObject("descontoAutorizadoEm")))    // quando liberou
	cJustDes := AllTrim(cValToChar(oOrc:GetJsonObject("descontoJustificativa")))   // por que liberou

	// vendedorChave e condicaoPagamentoChave voltam como a chave de integracao
	// que saiu daqui (01-000234, ou -000234 em tabela compartilhada); o pedido
	// guarda so o codigo, sem filial e sem hifen.
	cVend := U_BJSEMFIL(cVend, {"A3_FILIAL", "A3_COD"})
	cCond := U_BJSEMFIL(cCond, {"E4_FILIAL", "E4_CODIGO"})

	If !Empty(cVdInc)
		cVdInc := U_BJSEMFIL(cVdInc, {"A3_FILIAL", "A3_COD"})
	EndIf

	If Empty(cChvCli) .Or. ValType(aItJson) != "A" .Or. Len(aItJson) == 0
		BJErroOrc(cSeqMae, cSeq, cIdPlat, "Orcamento sem cliente ou sem itens. Pedido nao foi criado.")
		RestArea(aArea)
		Return ""
	EndIf

	// O clienteChave volta como saiu daqui: filial-codigo-loja, separados por
	// hifen. A filial nao entra na SA1, e o Protheus precisa do codigo e da loja
	// em campos separados.
	aParte := U_BJCHAVE(cChvCli, {"A1_FILIAL", "A1_COD", "A1_LOJA"})

	If Len(aParte) == 3
		cCliente := aParte[2]
		cLoja    := aParte[3]
	Else
		// Chave sem o prefixo de filial: codigo e loja colados
		cCliente := SubStr(cChvCli, 1, Len(cChvCli) - nTamLoj)
		cLoja    := Right(cChvCli, nTamLoj)
	EndIf

	// Posiciona a SA1 e a deixa posicionada: o cabecalho puxa dela natureza,
	// condicao, tabela de preco e vendedor quando a plataforma nao mandou.
	dbSelectArea("SA1")
	SA1->(dbSetOrder(1))

	If !SA1->(dbSeek(xFilial("SA1") + PadR(cCliente, TamSX3("A1_COD")[1]) + PadR(cLoja, TamSX3("A1_LOJA")[1])))
		BJErroOrc(cSeqMae, cSeq, cIdPlat, "Cliente " + cChvCli + " nao encontrado na SA1. Pedido nao foi criado.")
		RestArea(aArea)
		Return ""
	EndIf

	If Empty(cVend)
		cVend := AllTrim(SA1->A1_VEND)
	EndIf

	If Empty(cCond)
		cCond := AllTrim(SA1->A1_COND)
	EndIf

	// Guarda o topo do semaforo de numeracao antes do ExecAuto.
	nSaveSx8 := GetSx8Len()

	// Data de emissao. A API devolve ISO 8601: "2026-08-26T00:00:00.000Z", e o
	// pedido nao pode nascer com data anterior a do sistema.
	cDtEmis  := AllTrim(cValToChar(oOrc:GetJsonObject("dtEmissao")))
	dEmissao := dDataBase

	If Len(cDtEmis) >= 10
		dEmissao := SToD(StrTran(SubStr(cDtEmis, 1, 10), "-", ""))
	EndIf

	If Empty(dEmissao) .Or. dEmissao < dDataBase
		dEmissao := dDataBase
	EndIf

	aAdd(aCabec, {"C5_FILIAL" , xFilial("SC5"), Nil})
	aAdd(aCabec, {"C5_TIPO"   , "N"           , Nil})
	aAdd(aCabec, {"C5_CLIENTE", cCliente      , Nil})
	aAdd(aCabec, {"C5_LOJACLI", cLoja         , Nil})
	aAdd(aCabec, {"C5_EMISSAO", dEmissao      , Nil})

	If !Empty(cVend)
		aAdd(aCabec, {"C5_VEND1", cVend, Nil})
	EndIf

	// Vendedor que incluiu o orcamento quando nao e o da carteira (quem atende
	// outras carteiras, supervisor). Vazio quando foi o proprio vendedor.
	If !Empty(cVdInc) .And. SC5->(FieldPos("C5_XVDMAX")) > 0
		aAdd(aCabec, {"C5_XVDMAX", cVdInc, Nil})
	EndIf

	If !Empty(cCond)
		aAdd(aCabec, {"C5_CONDPAG", cCond, Nil})
	EndIf

	If !Empty(SA1->A1_TABELA)
		aAdd(aCabec, {"C5_TABELA", SA1->A1_TABELA, Nil})
	EndIf

	If !Empty(SA1->A1_NATUREZ)
		aAdd(aCabec, {"C5_NATUREZ", SA1->A1_NATUREZ, Nil})
	EndIf

	// Origem do pedido, obrigatoria no dicionario: pedido vindo da plataforma BJ
	If SC5->(FieldPos("C5_ORGPED")) > 0
		aAdd(aCabec, {"C5_ORGPED", "P", Nil})   // plataforma BJ
	EndIf

	// Id do orcamento da plataforma (UUID), para o retorno achar a origem: o pedido
	// carrega o elo, e nao so a SZZ. Campo a criar na SC5: C5_XIDPLA, caractere 36.
	If SC5->(FieldPos("C5_XIDPLA")) > 0
		aAdd(aCabec, {"C5_XIDPLA", AllTrim(cIdPlat), Nil})
	Else
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "C5_XIDPLA nao existe na SC5: o pedido do orcamento " + cIdPlat + " sai sem o id da plataforma.", 0, 0, {})
	EndIf

	// Tipo de venda, obrigatorio no dicionario e usado pelo SX5NOTA para escolher
	// a serie. Combo: 01=Venda;02=Pecas;03=Servicos;04=Comodato
	If SC5->(FieldPos("C5_YTPVEN")) > 0
		aAdd(aCabec, {"C5_YTPVEN", "01", Nil})   // venda
	EndIf

	// Os campos abaixo seguem o pedido da Maxima (Faturamento/Maxima/IMPPED.prw),
	// o outro pedido que entra no ERP vindo de fora.
	If SC5->(FieldPos("C5_FORPGT")) > 0
		If Empty(SA1->A1_FORPGT)
			aAdd(aCabec, {"C5_FORPGT", "B", Nil})   // sem forma no cliente: a mesma da Maxima
		Else
			aAdd(aCabec, {"C5_FORPGT", SA1->A1_FORPGT, Nil})
		EndIf
	EndIf

	If SC5->(FieldPos("C5_DTIMP")) > 0
		aAdd(aCabec, {"C5_DTIMP", Date(), Nil})
	EndIf

	If SC5->(FieldPos("C5_HRIMP")) > 0
		aAdd(aCabec, {"C5_HRIMP", Time(), Nil})
	EndIf

	If SC5->(FieldPos("C5_XSTATUS")) > 0
		aAdd(aCabec, {"C5_XSTATUS", "P", Nil})
	EndIf

	// 0=Nao Aplica;1=Presencial;2=Nao Presencial,Net;3=Nao Presencial,TeleAtendi.;
	// 5=Presencial,ForadoEstab.;9=Nao Presencial,outros
	If SC5->(FieldPos("C5_INDPRES")) > 0
		aAdd(aCabec, {"C5_INDPRES", "1", Nil})   // presencial
	EndIf

	// Decisao do usuario (10/11/2026): o pedido do vendedor (quem e por que) e a
	// liberacao (quem, quando e por que) vao no C5_XOBSVEN, depois da observacao
	// do vendedor, para o pedido mostrar no ERP a autorizacao que destravou o
	// orcamento. O campo e Memo, entao o texto inteiro cabe.
	If !Empty(cJustDes)
		cTxtDes := ""

		If !Empty(cSolMot)
			cTxtDes := "Desconto pedido"

			If !Empty(cSolPor)
				cTxtDes += " por " + cSolPor
			EndIf

			cTxtDes += ": " + cSolMot + " | "
		EndIf

		cTxtDes += "Desconto autorizado"

		If !Empty(cAutPor)
			cTxtDes += " por " + cAutPor
		EndIf

		If !Empty(cAutEm)
			cTxtDes += " em " + cAutEm
		EndIf

		cTxtDes += ": " + cJustDes

		If Empty(cObs)
			cObs := cTxtDes
		Else
			cObs += " | " + cTxtDes
		EndIf
	EndIf

	// A ordem de compra vai na frente do texto: se o campo for caractere e o
	// texto for cortado, ela e a parte que nao pode se perder.
	If !Empty(cPedCli)
		If Empty(cObs)
			cObs := "Ordem/Pedido de compra n.: " + cPedCli
		Else
			cObs := "Ordem/Pedido de compra n.: " + cPedCli + " | " + cObs
		EndIf
	EndIf

	// A observacao so entra se o campo existir neste dicionario
	If !Empty(cObs) .And. SC5->(FieldPos("C5_XOBSVEN")) > 0
		// Campo caractere: corta no tamanho do dicionario, senao o ExecAuto pode
		// recusar o pedido inteiro por causa do texto. Memo nao tem limite.
		If TamSX3("C5_XOBSVEN")[3] != "M"
			nTamObs := TamSX3("C5_XOBSVEN")[1]

			If Len(cObs) > nTamObs
				FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Observacao do orcamento " + cIdPlat + " cortada em " + cValToChar(nTamObs) + " caracteres (tamanho do C5_XOBSVEN).", 0, 0, {})
				cObs := Left(cObs, nTamObs)
			EndIf
		EndIf

		aAdd(aCabec, {"C5_XOBSVEN", cObs, Nil})
	EndIf

	// Itens do pedido. Produto que nao existe na SB1 ou linha sem quantidade sao
	// ignorados com WARN - um item ruim nao derruba o pedido inteiro.
	dbSelectArea("SB1")
	SB1->(dbSetOrder(1))

	For nX := 1 To Len(aItJson)

		cProd  := AllTrim(cValToChar(aItJson[nX]:GetJsonObject("produtoChave")))
		nQtd   := aItJson[nX]:GetJsonObject("quantidade")
		nPreco := aItJson[nX]:GetJsonObject("vlrUnitario")

		// O produtoChave volta como a chave de integracao (01-11400443); a SB1
		// guarda so o B1_COD, sem filial e sem hifen.
		cProd := U_BJSEMFIL(cProd, {"B1_FILIAL", "B1_COD"})

		If Empty(cProd) .Or. ValType(nQtd) != "N" .Or. nQtd <= 0
			FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Item " + cValToChar(nX) + " sem produto ou sem quantidade. Ignorado.", 0, 0, {})
			Loop
		EndIf

		If !SB1->(dbSeek(xFilial("SB1") + PadR(cProd, TamSX3("B1_COD")[1])))
			FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Produto " + cProd + " nao existe na SB1. Item ignorado.", 0, 0, {})
			Loop
		EndIf

		If ValType(nPreco) != "N"
			nPreco := 0
		EndIf

		cTes   := AllTrim(SB1->B1_TS)
		cItem  := Soma1(cItem)
		aLinha := {}

		aAdd(aLinha, {"C6_ITEM"   , cItem                  , Nil})
		aAdd(aLinha, {"C6_PRODUTO", cProd                  , Nil})
		aAdd(aLinha, {"C6_QTDVEN" , nQtd                   , Nil})
		aAdd(aLinha, {"C6_QTDLIB" , 0                      , Nil})
		aAdd(aLinha, {"C6_PRCVEN" , nPreco                 , Nil})
		aAdd(aLinha, {"C6_VALOR"  , Round(nQtd * nPreco, 2), Nil})

		If !Empty(SB1->B1_UM)
			aAdd(aLinha, {"C6_UM", SB1->B1_UM, Nil})
		EndIf
		If !Empty(cTes)
			aAdd(aLinha, {"C6_TES", cTes, Nil})
		EndIf
		If !Empty(SB1->B1_LOCPAD)
			aAdd(aLinha, {"C6_LOCAL", SB1->B1_LOCPAD, Nil})
		EndIf
		// Ordem de compra do cliente em todos os itens (C6_PEDCLI, 9 caracteres;
		// a plataforma ja limita o tamanho).
		If !Empty(cPedCli)
			aAdd(aLinha, {"C6_PEDCLI", Left(cPedCli, TamSX3("C6_PEDCLI")[1]), Nil})
		EndIf

		aAdd(aItens, aLinha)

	Next nX

	If Len(aItens) == 0
		BJErroOrc(cSeqMae, cSeq, cIdPlat, "Nenhum item do orcamento pode ser convertido. Pedido nao foi criado.")
		RestArea(aArea)
		Return ""
	EndIf

	// ---------------------------------------------------------------------
	// A transacao que impede o pedido duplicado.
	//
	// O pedido e a marcacao da mensagem gravam juntos, ou nenhum dos dois. Se a
	// marcacao falhar, o pedido volta atras com ela e o registro da plataforma e
	// reprocessado do zero no ciclo seguinte, sem deixar orfao na SC5.
	//
	// **Nao tire a chamada de U_BJGRAVA de dentro deste bloco.** Fora dele volta a
	// existir o intervalo em que o pedido esta gravado e ninguem sabe - e o ciclo
	// seguinte cria um segundo. Nada quebra e nada avisa.
	//
	// Nao ha chamada de tela aqui dentro: em job nao existe interface, e UI em
	// transacao segura o lock do banco.
	// ---------------------------------------------------------------------
	Begin Transaction

		dbSelectArea("SC5")
		MSExecAuto({|x, y, z| MATA410(x, y, z)}, aCabec, aItens, 3)

		If lMsErroAuto

			cLogErr := BJLogAuto()

			DisarmTransaction()

		Else

			// O MATA410 deixa a SC5 posicionada no pedido que acabou de gravar.
			cNumPed := AllTrim(SC5->C5_NUM)

			If Empty(cNumPed)
				cLogErr := "Pedido gerado, mas a SC5 nao ficou posicionada para ler o numero."
				DisarmTransaction()
			ElseIf !U_BJGRAVA(cSeqMae, cSeq, "2", 0, "Pedido " + cNumPed + " criado por MATA410.", cNumPed)
				cLogErr := "Pedido " + cNumPed + " criado, mas a mensagem " + cSeq + " nao pode ser marcada. " + ;
					"A transacao foi desfeita para nao deixar pedido sem rastro."
				cNumPed := ""
				DisarmTransaction()
			EndIf

		EndIf

	End Transaction

	If Empty(cNumPed)

		// Devolve todos os numeros consumidos, nao apenas o ultimo.
		While GetSx8Len() > nSaveSx8
			RollBackSx8()
		End

		BJErroOrc(cSeqMae, cSeq, cIdPlat, "ExecAuto MATA410: " + cLogErr)
		RestArea(aArea)
		Return ""
	EndIf

	ConfirmSx8()

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento da plataforma " + cIdPlat + " criou o pedido " + cNumPed + ;
		" na SC5.", 0, 0, {})

	RestArea(aArea)

Return cNumPed

/*/{Protheus.doc} BJVincula
Avisa a plataforma que o orcamento dela virou um Pedido de Venda no ERP.
Pedido e itens voltam juntos: a chave de integracao do SC5 e, para cada item do
orcamento, a do SC6 gerado a partir dele. O item e casado pelo produto, na
ordem do C6_ITEM, contra o que o pedido realmente gravou - item que o pedido
pulou (produto inexistente, sem quantidade) nao tem SC6 e volta sem chave.
Por ler a SC6 gravada, serve tanto logo depois do MATA410 quanto no ciclo
seguinte, quando so o aviso tinha falhado.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cIdPlat, character, Id interno da plataforma (UUID)
@param   cNumPed, character, C5_NUM do pedido criado
@param   oOrc   , object   , Orcamento devolvido pela API, com o id de cada item
@return  logical, .T. quando a plataforma aceitou o vinculo
/*/
Static Function BJVincula(cIdPlat, cNumPed, oOrc)

	Local lRet    := .F.
	Local cResp   := ""
	Local cErro   := ""
	Local cQuery  := ""
	Local cAlias  := ""
	Local cProd   := ""
	Local nHttp   := 0
	Local nX      := 0
	Local nY      := 0
	Local aSc6    := {}
	Local aItens  := {}
	Local aItJson := {}
	Local oJson   := Nil
	Local oItem   := Nil
	Local oStmt   := Nil

	// Itens gravados no pedido: {chave, produto, ja casado}
	cQuery := "SELECT C6_FILIAL, C6_NUM, C6_ITEM, C6_PRODUTO "
	cQuery += "  FROM " + RetSqlName("SC6") + " SC6 "
	cQuery += " WHERE SC6.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SC6.C6_FILIAL  = ? "
	cQuery += "   AND SC6.C6_NUM     = ? "
	cQuery += " ORDER BY C6_ITEM "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SC6"))
	oStmt:SetString(2, PadR(cNumPed, TamSX3("C6_NUM")[1]))

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		// Chave de integracao do item: a chave unica da SC6 (X2_UNICO)
		aAdd(aSc6, {(cAlias)->C6_FILIAL + "-" + (cAlias)->C6_NUM + "-" + (cAlias)->C6_ITEM + "-" + (cAlias)->C6_PRODUTO, ;
			AllTrim((cAlias)->C6_PRODUTO), .F.})
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	aItJson := oOrc:GetJsonObject("itens")

	If ValType(aItJson) == "A"
		For nX := 1 To Len(aItJson)
			cProd := AllTrim(U_BJSEMFIL(AllTrim(cValToChar(aItJson[nX]:GetJsonObject("produtoChave"))), {"B1_FILIAL", "B1_COD"}))
			nY    := aScan(aSc6, {|x| !x[3] .And. x[2] == cProd})

			If nY > 0 .And. ValType(aItJson[nX]:GetJsonObject("id")) == "C"
				aSc6[nY][3] := .T.
				oItem := JsonObject():New()
				oItem["id"]    := aItJson[nX]:GetJsonObject("id")
				oItem["chave"] := aSc6[nY][1]
				aAdd(aItens, oItem)
			EndIf
		Next nX
	EndIf

	// Chave de integracao do pedido: a chave unica da SC5 (X2_UNICO)
	oJson := JsonObject():New()
	oJson["chave"]     := xFilial("SC5") + "-" + PadR(cNumPed, TamSX3("C5_NUM")[1])
	oJson["codigoErp"] := AllTrim(cNumPed)
	oJson["itens"]     := aItens

	lRet := U_BJHTTP("PATCH", "/integracao/orcamentos/pendentes" + "/" + AllTrim(cIdPlat), oJson:ToJson(), @cResp, @nHttp, @cErro)

	oJson := Nil

	If lRet
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento da plataforma " + cIdPlat + " vinculado ao pedido " + ;
			cNumPed + " do ERP (" + cValToChar(Len(aItens)) + " itens).", 0, 0, {})
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao vincular " + cIdPlat + " ao pedido " + cNumPed + ;
			" (HTTP " + cValToChar(nHttp) + "): " + cErro, 0, 0, {})
		ConOut("[BJPLA] U_BJRETORNO - falha ao vincular " + cIdPlat + " ao pedido " + cNumPed + " (HTTP " + cValToChar(nHttp) + "): " + cErro)
	EndIf

Return lRet

/*/{Protheus.doc} BJLogAuto
Devolve o log de erro do ultimo ExecAuto como texto de uma linha.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@return  character, Log concatenado
/*/
Static Function BJLogAuto()

	Local cRet := ""
	Local aLog := {}
	Local nX   := 0

	aLog := GetAutoGRLog()

	For nX := 1 To Len(aLog)
		cRet += AllTrim(StrTran(StrTran(aLog[nX], Chr(13), " "), Chr(10), " ")) + " | "
	Next nX

	If Empty(cRet)
		cRet := "Sem detalhamento no log do ExecAuto."
	EndIf

Return SubStr(cRet, 1, 400)

/*/{Protheus.doc} BJErroOrc
Grava a falha da criacao do pedido na mensagem e no log, e avisa a
plataforma: o orcamento passa a mostrar "Erro de integracao" com o motivo, em
vez de ficar "aguardando" sem explicacao. O orcamento continua pendente la e
volta no proximo ciclo; o vinculo, quando der certo, limpa o erro.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cSeqMae, character, Lote (ZY_CODIGO) da mensagem
@param   cSeq   , character, Sequencia da mensagem na fila
@param   cIdPlat, character, Id interno da plataforma
@param   cMsg   , character, Motivo da falha
@return  Nil
/*/
Static Function BJErroOrc(cSeqMae, cSeq, cIdPlat, cMsg)

	Local cResp := ""
	Local cErro := ""
	Local nHttp := 0
	Local oJson := Nil

	FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Orcamento " + cIdPlat + ": " + cMsg, 0, 0, {})
	ConOut("[BJPLA] U_BJRETORNO - orcamento " + cIdPlat + ": " + cMsg)

	U_BJGRAVA(cSeqMae, cSeq, "3", 0, cMsg, "")

	// O aviso nao muda nada aqui: se falhar, o erro ja esta na SZZ e o
	// orcamento volta no proximo ciclo, que avisa de novo.
	oJson := JsonObject():New()
	oJson["mensagem"] := SubStr(cMsg, 1, 2000)

	If !U_BJHTTP("PATCH", "/integracao/orcamentos/pendentes/" + AllTrim(cIdPlat) + "/erro", oJson:ToJson(), @cResp, @nHttp, @cErro)
		ConOut("[BJPLA] U_BJRETORNO - falha ao avisar a recusa do orcamento " + cIdPlat + " (HTTP " + cValToChar(nHttp) + "): " + cErro)
	EndIf

	oJson := Nil

Return Nil

// ===========================================================================
// ALTERACOES DE CLIENTE APROVADAS NA PLATAFORMA
// ===========================================================================

/*/{Protheus.doc} BJLeAltCli
Aplica na SA1 as alteracoes de cliente: primeiro as que a plataforma oferece
agora (GET), depois as mensagens que ficaram pendentes ou com erro na SZZ e que
a plataforma nao oferece mais. A SZZ guarda o payload inteiro (ZZ_JSON), entao a
tentativa seguinte nao depende de a API devolver o item de novo (REQ-001).
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJLeAltCli(aTotal, cSeqMae)

	Local cResp  := ""
	Local cErro  := ""
	Local nHttp  := 0
	Local nX     := 0
	Local lGet   := .F.
	Local oJson  := Nil
	Local oItem  := Nil
	Local aDados := {}
	Local aIds   := {}
	Local aRecs  := {}
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil
	Local cJson  := ""
	Local cDiag  := ""
	Local nMaxRe := 100
	Local nRefez := 0

	lGet := U_BJHTTP("GET", "/integracao/clientes/alteracoes" + "?pageSize=100&page=1", "", @cResp, @nHttp, @cErro)

	// Diagnostico: o que o GET devolveu neste ciclo, num arquivo que se sobrescreve (nao
	// acumula). Sem isso, 404 e "data" vazio saem do ciclo sem nenhum rastro visivel.
	MakeDir("\bjpla")
	MakeDir("\bjpla\erros")
	MakeDir("\bjpla\erros\" + cEmpAnt)
	cDiag := DToC(Date()) + " " + Time() + CRLF + ;
		"Versao  : BJLeAltCli com MSExecAuto, conferencia na SA1 e ERP mantido nas antigas (15/12/2026)" + CRLF + ;
		"Filial  : " + cFilAnt + " / SZZ = [" + xFilial("SZZ") + "]" + CRLF + ;
		"Sucesso : " + cValToChar(lGet) + CRLF + ;
		"HTTP    : " + cValToChar(nHttp) + CRLF + ;
		"Erro    : " + cErro + CRLF + ;
		"Tamanho : " + cValToChar(Len(cResp)) + CRLF + ;
		"Resposta:" + CRLF + SubStr(cResp, 1, 4000) + CRLF
	MemoWrite("\bjpla\erros\" + cEmpAnt + "\ultimo_get_alteracoes.txt", cDiag)

	// 1. O que a plataforma oferece agora
	If !lGet

		If nHttp == 404
			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Rota " + "/integracao/clientes/alteracoes" + " ainda nao existe na API. " + ;
				"Retorno de alteracao de cliente ignorado neste ciclo.", 0, 0, {})
		Else
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar alteracoes de cliente: " + cErro, 0, 0, {})
			aTotal[4] += 1
		EndIf

	Else

		oJson := JsonObject():New()

		If oJson:FromJson(cResp) != Nil
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar alteracoes de cliente.", 0, 0, {})
			aTotal[4] += 1
		Else
			aDados := oJson:GetJsonObject("data")
			If ValType(aDados) != "A"
				aDados := {}
			EndIf
		EndIf

	EndIf

	For nX := 1 To Len(aDados)
		If ValType(aDados[nX]) == "J"
			aAdd(aIds, AllTrim(cValToChar(aDados[nX]:GetJsonObject("id"))))
		EndIf
		aTotal[1] += 1
		BJAplicCli(aDados[nX], @aTotal, cSeqMae)
	Next nX

	// 2. Pendentes e com erro na SZZ que a plataforma nao devolveu agora. Os que a plataforma
	// devolveu ja foram tratados acima, com o valor atual do cadastro.
	// No maximo nMaxRe por ciclo, da tentativa mais antiga para a mais nova: em
	// 14/12/2026 eram 1.092 (empresa 01) e 535 (02) refeitas a cada ciclo, o
	// retorno levava mais de meia hora e o orcamento aprovado esperava.
	cQuery := "SELECT SZZ.R_E_C_N_O_ AS REC "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_ENTID   = ? "
	cQuery += "   AND SZZ.ZZ_TIPO    = ? "
	cQuery += "   AND SZZ.ZZ_STATUS IN ('1', '3') "
	cQuery += " ORDER BY SZZ.ZZ_DTEXEC, SZZ.ZZ_HREXEC, SZZ.ZZ_CODIGO, SZZ.ZZ_SEQUEN "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR("clientes-alteracoes", TamSX3("ZZ_ENTID")[1]))
	oStmt:SetString(3, "E")   // entrada: plataforma -> ERP

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		aAdd(aRecs, (cAlias)->REC)
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	dbSelectArea("SZZ")

	cDiag += "SZZ pendentes/erro (clientes-alteracoes, E): " + cValToChar(Len(aRecs)) + CRLF
	MemoWrite("\bjpla\erros\" + cEmpAnt + "\ultimo_get_alteracoes.txt", cDiag)

	For nX := 1 To Len(aRecs)

		If nRefez >= nMaxRe
			Exit   // o resto fica para os proximos ciclos
		EndIf

		SZZ->(dbGoTo(aRecs[nX]))
		cJson := SZZ->ZZ_JSON

		oItem := JsonObject():New()

		If oItem:FromJson(cJson) == Nil .And. ValType(oItem:GetJsonObject("id")) == "C"
			If aScan(aIds, AllTrim(oItem:GetJsonObject("id"))) == 0
				cDiag += "  recno " + cValToChar(aRecs[nX]) + " id " + oItem:GetJsonObject("id") + ": chamando BJAplicCli" + CRLF
				MemoWrite("\bjpla\erros\" + cEmpAnt + "\ultimo_get_alteracoes.txt", cDiag)
				aTotal[1] += 1
				nRefez    += 1
				BJAplicCli(oItem, @aTotal, cSeqMae, .T.)
			Else
				cDiag += "  recno " + cValToChar(aRecs[nX]) + ": ja veio no GET, tratado acima" + CRLF
			EndIf
		Else
			cDiag += "  recno " + cValToChar(aRecs[nX]) + ": ZZ_JSON invalido ou sem id" + CRLF
		EndIf

	Next nX

	MemoWrite("\bjpla\erros\" + cEmpAnt + "\ultimo_get_alteracoes.txt", cDiag + "Fim BJLeAltCli." + CRLF)

Return Nil

/*/{Protheus.doc} BJAplicCli
Aplica na SA1 uma alteracao de cliente aprovada na plataforma e confirma la que
foi aplicada. Fluxo unico, de cima para baixo:
1. valida o item recebido;
2. se a SZZ ja tem a mensagem executada, so falta confirmar;
3. enfileira a mensagem na SZZ (REQ-001);
4. localiza o cliente na SA1 pela chave de integracao;
5. monta os campos pelo de-para (lista branca);
6. grava pelo CRMA980 e marca a mensagem como executada na mesma transacao
   (CON-001: cadastro alterado sem rastro voltaria a ser alterado no ciclo seguinte);
7. confirma na plataforma (PATCH .../aplicada).
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   oAlt   , object   , Alteracao devolvida pela API (item de clientes/alteracoes)
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@param   lAntiga, logical  , .T. quando a mensagem e antiga, refeita da SZZ: o que o ERP ja tem preenchido fica
@return  Nil
/*/
Static Function BJAplicCli(oAlt, aTotal, cSeqMae, lAntiga)

	Local cIdPlat   := ""
	Local cChvCli   := ""
	Local cResto    := ""
	Local cCliente  := ""
	Local cLoja     := ""
	Local cSeq      := ""
	Local nRecSZZ   := 0
	Local cErro     := ""
	Local nColErro  := 4
	Local lJaAplic  := .F.
	Local lOk       := .F.
	Local lIgual    := .F.
	Local nRecSA1   := 0
	Local cQuery    := ""
	Local cAlias    := ""
	Local oStmt     := Nil
	Local aMapa     := {}
	Local aCampos   := {}
	Local aAuto     := {}
	Local aAI0      := {}
	Local aLog      := {}
	Local nX        := 0
	Local nHifens   := 0
	Local nTamSeq   := TamSX3("ZZ_SEQUEN")[1]
	Local nTamLoj   := TamSX3("A1_LOJA")[1]
	Local oErrExec  := Nil
	Local bErro     := Nil
	Local cResp     := ""
	Local cErroHttp := ""
	Local nHttp     := 0
	Local cDirLog   := "\bjpla\erros\" + cEmpAnt + "\" + DToS(Date()) + "\"
	Local cArqLog   := ""
	Local cTxtLog   := ""
	Local cArqTraco := ""
	Local cTraco    := ""
	Local cMantido  := ""

	Default lAntiga := .F.

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oAlt) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Alteracao de cliente com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	cIdPlat := AllTrim(cValToChar(oAlt:GetJsonObject("id")))
	cChvCli := AllTrim(cValToChar(oAlt:GetJsonObject("clienteChave")))

	// Cliente criado na plataforma: ainda sem chave, entra por inclusao (CRMA980)
	If AllTrim(cValToChar(oAlt:GetJsonObject("operacao"))) == "incluir"
		BJInclCli(oAlt, @aTotal, cSeqMae)
		Return Nil
	EndIf

	If Empty(cIdPlat) .Or. Empty(cChvCli)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Alteracao de cliente sem id ou sem cliente. Ignorada.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	// Mensagens desta alteracao na SZZ (a plataforma devolve o mesmo id ate a confirmacao).
	// Alguma executada: a SA1 esta certa, falta so confirmar na plataforma.
	// So pendente (1) ou com erro (3): e a mesma mensagem tentando de novo, nao uma nova
	// (a mais recente e reaproveitada, para nao acumular linha pendente a cada ciclo).
	cQuery := "SELECT SZZ.R_E_C_N_O_ AS REC, SZZ.ZZ_STATUS "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_ENTID   = ? "
	cQuery += "   AND SZZ.ZZ_CHVORI  = ? "
	cQuery += "   AND SZZ.ZZ_TIPO    = ? "
	cQuery += " ORDER BY SZZ.R_E_C_N_O_ DESC "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR("clientes-alteracoes", TamSX3("ZZ_ENTID")[1]))
	oStmt:SetString(3, PadR(cIdPlat, TamSX3("ZZ_CHVORI")[1]))
	oStmt:SetString(4, "E")   // entrada: plataforma -> ERP

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		If (cAlias)->ZZ_STATUS == "2"
			lJaAplic := .T.
		ElseIf nRecSZZ == 0
			nRecSZZ := (cAlias)->REC
		EndIf
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	// Tentativa repetida: reabre a mesma linha com o payload de agora
	If !lJaAplic .And. nRecSZZ > 0

		dbSelectArea("SZZ")
		SZZ->(dbGoTo(nRecSZZ))

		If RecLock("SZZ", .F.)
			cSeq := SZZ->ZZ_SEQUEN
			SZZ->ZZ_STATUS := "1"   // pendente
			SZZ->ZZ_JSON   := oAlt:ToJson()
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 1: mensagem reaberta"
			SZZ->(MsUnlock())
		Else
			cErro := "Nao foi possivel reabrir a mensagem na fila (SZZ)."
		EndIf

	EndIf

	If !lJaAplic .And. nRecSZZ == 0

		// Proxima sequencia da SZZ: MAX()+1 da filial, como nas demais mensagens
		cQuery := "SELECT MAX(ZZ_SEQUEN) AS MAXSEQ "
		cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
		cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SZZ.ZZ_FILIAL  = ? "

		oStmt := FWExecStatement():New(ChangeQuery(cQuery))
		oStmt:SetString(1, xFilial("SZZ"))
		cAlias := oStmt:OpenAlias()

		If (cAlias)->(!Eof()) .And. !Empty((cAlias)->MAXSEQ)
			cSeq := Soma1(PadL(AllTrim((cAlias)->MAXSEQ), nTamSeq, "0"))
		Else
			cSeq := StrZero(1, nTamSeq)
		EndIf

		(cAlias)->(dbCloseArea())
		oStmt:Destroy()

		dbSelectArea("SZZ")

		If RecLock("SZZ", .T.)
			SZZ->ZZ_FILIAL := xFilial("SZZ")
			SZZ->ZZ_CODIGO := cSeqMae
			SZZ->ZZ_SEQUEN := cSeq
			SZZ->ZZ_TIPO   := "E"
			SZZ->ZZ_ENTID  := "clientes-alteracoes"
			SZZ->ZZ_CHVORI := cIdPlat
			SZZ->ZZ_VERBO  := "GET"
			SZZ->ZZ_STATUS := "1"   // pendente
			SZZ->ZZ_HTTP   := 0
			SZZ->ZZ_JSON   := oAlt:ToJson()
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 1: mensagem criada"
			SZZ->ZZ_DTCRIA := Date()
			SZZ->ZZ_HRCRIA := Time()
			SZZ->(MsUnlock())
			nRecSZZ := SZZ->(Recno())
		Else
			cSeq  := ""
			cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
		EndIf

	EndIf

	// Chave de integracao FILIAL-COD-LOJA ("01-000234-01" ou "-000234-01" em tabela
	// compartilhada). Sem os dois hifens, assume codigo e loja colados.
	If !lJaAplic .And. Empty(cErro)

		nHifens := Len(cChvCli) - Len(StrTran(cChvCli, "-", ""))

		If nHifens == 2
			cResto   := SubStr(cChvCli, At("-", cChvCli) + 1)
			cCliente := SubStr(cResto, 1, At("-", cResto) - 1)
			cLoja    := SubStr(cResto, At("-", cResto) + 1)
		Else
			cCliente := SubStr(cChvCli, 1, Len(cChvCli) - nTamLoj)
			cLoja    := Right(cChvCli, nTamLoj)
		EndIf

		dbSelectArea("SA1")
		SA1->(dbSetOrder(1))   // A1_FILIAL + A1_COD + A1_LOJA

		If !SA1->(dbSeek(xFilial("SA1") + PadR(cCliente, TamSX3("A1_COD")[1]) + PadR(cLoja, nTamLoj)))
			cErro := "Cliente " + cChvCli + " nao encontrado na SA1."
		Else
			nRecSA1 := SA1->(Recno())
		EndIf

	EndIf

	// De-para dos campos que a plataforma pode alterar na SA1. E lista branca:
	// campo fora dela nao volta, por mais que a plataforma mande.
	// Tipos: C texto, N numero, D data ISO, B booleano (1=Sim;2=Nao),
	// T tipo de contato (texto -> 1 a 4), R referencia a outro cadastro.
	//         Campo no contrato          Campo na SA1  Tipo
	If !lJaAplic .And. Empty(cErro)


		aMapa   := BJMapaCli()
		aCampos := BJCposCli(oAlt, aMapa)

		If Len(aCampos) == 0
			cErro    := "Alteracao sem nenhum campo reconhecido no de-para."
			nColErro := 3
		Else
			// Alteracao antiga refeita da SZZ: campo que o ERP ja tem preenchido com
			// outro conteudo fica como esta, porque pode ter sido corrigido depois da
			// aprovacao. Diferenca so de pontuacao segue e grava (decisao do usuario,
			// 15/12/2026). Alteracao que chega agora pelo GET grava tudo.
			If lAntiga
				aCampos := BJMantERP(aCampos, @cMantido)
			EndIf

			// A SA1 ja tem todos os valores: nao ha o que gravar. Encerra a
			// mensagem sem chamar o CRMA980 (14/12/2026).
			If Len(aCampos) == 0
				lIgual := .T.
			Else
				lIgual := BJCliIgual(aCampos, .F.)
			EndIf
		EndIf

	EndIf

	If lIgual

		SZZ->(dbGoTo(nRecSZZ))

		If RecLock("SZZ", .F.)
			SZZ->ZZ_STATUS := "2"   // executada
			SZZ->ZZ_HTTP   := 0
			SZZ->ZZ_DTEXEC := Date()
			SZZ->ZZ_HREXEC := Time()
			If Len(aCampos) == 0
				SZZ->ZZ_RETORN := "Cliente " + cChvCli + ": valores do ERP mantidos em" + cMantido + "."
			Else
				SZZ->ZZ_RETORN := "Cliente " + cChvCli + " ja estava com estes valores na SA1."
			EndIf
			SZZ->ZZ_CHVDES := cChvCli
			SZZ->(MsUnlock())
			lOk := .T.
		Else
			cErro := "Cliente ja atualizado, mas a mensagem " + cSeq + " nao pode ser marcada."
		EndIf

	EndIf

	// A gravacao na SA1 e a marcacao da mensagem andam juntas: se uma falha, a outra volta.
	// Nada de tela aqui (PAT-008) e nenhuma saida por Return/Exit de dentro da transacao.
	If !lJaAplic .And. !lIgual .And. Empty(cErro)

		// Rastro em disco (\bjpla\erros\...\cliente_<id>_rastro.txt): se a thread parar dentro
		// do CRMA980, o arquivo mostra que chegou ate la e com quais campos. Gravado antes
		// da chamada e de novo logo depois que ela volta.
		MakeDir("\bjpla")
		MakeDir("\bjpla\erros")
		MakeDir("\bjpla\erros\" + cEmpAnt)
		MakeDir(cDirLog)

		cArqTraco := cDirLog + "cliente_" + cIdPlat + "_rastro.txt"
		cTraco    := DToC(Date()) + " " + Time() + " SA1 " + cCliente + "/" + cLoja + " posicionada. Chamando CRMA980 com:" + CRLF
		For nX := 1 To Len(aCampos)
			cTraco += "    " + aCampos[nX][1] + " = " + cValToChar(aCampos[nX][2]) + CRLF
		Next nX
		MemoWrite(cArqTraco, cTraco)

		// Mesmo rastro na propria mensagem, fora da transacao, para ler pelo SQL:
		// ZZ_RETORN ficar em "Etapa 2" = a thread entrou no CRMA980 e nao voltou.
		SZZ->(dbGoTo(nRecSZZ))
		If RecLock("SZZ", .F.)
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 2: chamando CRMA980 com " + cValToChar(Len(aCampos)) + " campo(s)"
			SZZ->(MsUnlock())
		EndIf

		bErro := ErrorBlock({|e| Break(e)})

		Begin Transaction

			Begin Sequence

				// MSExecAuto com codigo e loja, como nos demais fontes que gravam a SA1
				// (UPD_SA1, portal_erp). O FWMVCRotAuto direto voltava .F. sem erro e nao
				// gravava: conferido na SA1 em 14/12/2026 (endereco, telefone e contatos vazios).
				aAdd(aAuto, {"A1_COD" , SA1->A1_COD , Nil})
				aAdd(aAuto, {"A1_LOJA", SA1->A1_LOJA, Nil})
				For nX := 1 To Len(aCampos)
					aAdd(aAuto, aCampos[nX])
				Next nX

				MSExecAuto({|x, y, z| CRMA980(x, y, z)}, aAuto, 4, aAI0)

				If lMsErroAuto
					aLog := GetAutoGRLog()
					For nX := 1 To Len(aLog)
						cErro += AllTrim(StrTran(StrTran(aLog[nX], Chr(13), " "), Chr(10), " ")) + " | "
					Next nX
					If Empty(cErro)
						cErro := "CRMA980 recusou a alteracao sem detalhamento."
					EndIf
				Else
					// Sem erro nao basta: so vale como gravado o que esta na SA1
					dbSelectArea("SA1")
					SA1->(dbGoTo(nRecSA1))
					lOk := BJCliIgual(aCampos, .T.)

					If !lOk
						cErro := "CRMA980 terminou sem erro, mas a SA1 nao ficou com o valor enviado em:"
						For nX := 1 To Len(aCampos)
							If !BJCliIgual({aCampos[nX]}, .T.)
								cErro += " " + aCampos[nX][1]
							EndIf
						Next nX
					EndIf
				EndIf

			Recover Using oErrExec

				lOk := .F.

				If Empty(cErro)
					cErro := "Erro nao tratado ao alterar o cliente pelo CRMA980."
					If ValType(oErrExec) == "O"
						cErro += " " + AllTrim(oErrExec:Description)
					EndIf
				EndIf

			End Sequence

			ErrorBlock(bErro)

			cTraco += DToC(Date()) + " " + Time() + " CRMA980 retornou: lOk=" + cValToChar(lOk) + " lMsErroAuto=" + cValToChar(lMsErroAuto) + " erro=" + cErro + CRLF
			MemoWrite(cArqTraco, cTraco)

			If lOk

				SZZ->(dbGoTo(nRecSZZ))

				If RecLock("SZZ", .F.)
					SZZ->ZZ_STATUS := "2"   // executada
					SZZ->ZZ_HTTP   := 0
					SZZ->ZZ_DTEXEC := Date()
					SZZ->ZZ_HREXEC := Time()
					If Empty(cMantido)
						SZZ->ZZ_RETORN := "Cliente " + cChvCli + " alterado por CRMA980."
					Else
						SZZ->ZZ_RETORN := "Cliente " + cChvCli + " alterado por CRMA980. Mantido do ERP:" + cMantido
					EndIf
					SZZ->ZZ_CHVDES := cChvCli
					SZZ->(MsUnlock())
				Else
					lOk   := .F.
					cErro := "Cliente alterado, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf

			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

	EndIf

	// Nunca confirmar na plataforma o que nao se sabe gravado
	If !lJaAplic .And. !lOk .And. Empty(cErro)
		cErro := "Alteracao sem confirmacao de gravacao na SA1."
	EndIf

	// Falha em qualquer etapa acima: a mensagem fica com erro na SZZ, visivel no monitor
	If !Empty(cErro)

		// Log em disco no servidor (protheus_data), um arquivo por erro, em
		// \bjpla\erros\<empresa>\<data>\. Leva o texto inteiro do ExecAuto, sem o
		// corte de 400 caracteres da SZZ, e os campos que foram enviados ao CRMA980.
		// Falha ao gravar o arquivo nao muda o resultado: a SZZ continua sendo o registro.
		cTxtLog := "Data/hora : " + DToC(Date()) + " " + Time() + CRLF
		cTxtLog += "Empresa   : " + cEmpAnt + "/" + cFilAnt + CRLF
		cTxtLog += "Rotina    : BJAplicCli (CRMA980, alteracao)" + CRLF
		cTxtLog += "Id        : " + cIdPlat + CRLF
		cTxtLog += "Cliente   : " + cChvCli + CRLF
		cTxtLog += "Lote/seq  : " + cSeqMae + "/" + cSeq + CRLF
		cTxtLog += "Erro      : " + cErro + CRLF + CRLF
		cTxtLog += "Campos enviados:" + CRLF
		For nX := 1 To Len(aCampos)
			cTxtLog += "  " + aCampos[nX][1] + " = " + cValToChar(aCampos[nX][2]) + CRLF
		Next nX
		cTxtLog += CRLF + "Log do ExecAuto:" + CRLF
		For nX := 1 To Len(aLog)
			cTxtLog += aLog[nX] + CRLF
		Next nX

		MakeDir("\bjpla")
		MakeDir("\bjpla\erros")
		MakeDir("\bjpla\erros\" + cEmpAnt)
		MakeDir(cDirLog)

		cArqLog := cDirLog + "cliente_" + cIdPlat + "_" + StrTran(Time(), ":", "") + ".txt"

		If !MemoWrite(cArqLog, cTxtLog)
			FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Nao foi possivel gravar o log em disco: " + cArqLog, 0, 0, {})
			cArqLog := ""
		EndIf

		cErro := SubStr(StrTran(StrTran(cErro, Chr(13), " "), Chr(10), " "), 1, 400)

		If !Empty(cArqLog)
			cErro += " | Log: " + cArqLog
		EndIf

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Alteracao de cliente " + cIdPlat + ": " + cErro, 0, 0, {})

		If nRecSZZ > 0
			SZZ->(dbGoTo(nRecSZZ))
			If RecLock("SZZ", .F.)
				SZZ->ZZ_STATUS := "3"   // erro
				SZZ->ZZ_HTTP   := 0
				SZZ->ZZ_DTEXEC := Date()
				SZZ->ZZ_HREXEC := Time()
				SZZ->ZZ_RETORN := cErro
				SZZ->(MsUnlock())
			EndIf
		EndIf

		aTotal[nColErro] += 1
		Return Nil

	EndIf

	// Aplicada (agora ou num ciclo anterior): a plataforma tira o item da fila.
	// 409 = a plataforma ja tinha esse item como enviado (o ERP reenvia a confirmacao
	// depois de uma queda, ou reaplica uma mensagem da SZZ): a SA1 esta certa, vale como feito.
	If U_BJHTTP("PATCH", "/integracao/clientes/alteracoes/" + cIdPlat + "/aplicada", "{}", @cResp, @nHttp, @cErroHttp) .Or. nHttp == 409
		aTotal[2] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar a alteracao " + cIdPlat + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

// ===========================================================================
// CLIENTE NOVO CRIADO NA PLATAFORMA (operacao = incluir)
// ===========================================================================

/*/{Protheus.doc} BJMapaCli
De-para dos campos de cliente do contrato da plataforma para a SA1. E lista
branca: campo fora dela nao entra, por mais que a plataforma mande. Usado na
alteracao (BJAplicCli) e na inclusao (BJInclCli).
Tipos: C texto, N numero, D data ISO, B booleano (1=Sim;2=Nao),
T tipo de contato (texto -> 1 a 4), R referencia a outro cadastro.
@type    Static Function
@author  Ricardo P Sotomayor
@since   06/11/2026
@return  array, {{campo do contrato, campo da SA1, tipo}, ...}
/*/
Static Function BJMapaCli()

	Local aMapa := {}

	aAdd(aMapa, {"razaoSocial"            , "A1_NOME"   , "C"})
	aAdd(aMapa, {"nomeFantasia"           , "A1_NREDUZ" , "C"})
	aAdd(aMapa, {"cnpjCpf"                , "A1_CGC"    , "C"})
	aAdd(aMapa, {"inscricaoEstadual"      , "A1_INSCR"  , "C"})
	aAdd(aMapa, {"inscricaoMunicipal"     , "A1_INSCRM" , "C"})
	aAdd(aMapa, {"endereco"               , "A1_END"    , "C"})
	aAdd(aMapa, {"complemento"            , "A1_COMPLEM", "C"})
	aAdd(aMapa, {"bairro"                 , "A1_BAIRRO" , "C"})
	aAdd(aMapa, {"municipio"              , "A1_MUN"    , "C"})
	aAdd(aMapa, {"uf"                     , "A1_EST"    , "C"})
	aAdd(aMapa, {"cep"                    , "A1_CEP"    , "C"})
	aAdd(aMapa, {"contato"                , "A1_CONTATO", "C"})
	aAdd(aMapa, {"email"                  , "A1_EMAIL"  , "C"})
	aAdd(aMapa, {"telefone"               , "A1_TEL"    , "C"})
	aAdd(aMapa, {"celular"                , "A1_CELULAR", "C"})
	aAdd(aMapa, {"site"                   , "A1_HPAGE"  , "C"})
	aAdd(aMapa, {"contato1Tipo"           , "A1_CTTIP01", "T"})
	aAdd(aMapa, {"contato1Nome"           , "A1_CTNOM01", "C"})
	aAdd(aMapa, {"contato1Telefone"       , "A1_CTNUM01", "C"})
	aAdd(aMapa, {"contato1Whatsapp"       , "A1_CTWAT01", "B"})
	aAdd(aMapa, {"contato1Email"          , "A1_CTEML01", "C"})
	aAdd(aMapa, {"contato2Tipo"           , "A1_CTTIP02", "T"})
	aAdd(aMapa, {"contato2Nome"           , "A1_CTNOM02", "C"})
	aAdd(aMapa, {"contato2Telefone"       , "A1_CTNUM02", "C"})
	aAdd(aMapa, {"contato2Whatsapp"       , "A1_CTWAT02", "B"})
	aAdd(aMapa, {"contato2Email"          , "A1_CTEML02", "C"})
	aAdd(aMapa, {"contato3Tipo"           , "A1_CTTIP03", "T"})
	aAdd(aMapa, {"contato3Nome"           , "A1_CTNOM03", "C"})
	aAdd(aMapa, {"contato3Telefone"       , "A1_CTNUM03", "C"})
	aAdd(aMapa, {"contato3Whatsapp"       , "A1_CTWAT03", "B"})
	aAdd(aMapa, {"contato3Email"          , "A1_CTEML03", "C"})
	aAdd(aMapa, {"contato4Tipo"           , "A1_CTTIP04", "T"})
	aAdd(aMapa, {"contato4Nome"           , "A1_CTNOM04", "C"})
	aAdd(aMapa, {"contato4Telefone"       , "A1_CTNUM04", "C"})
	aAdd(aMapa, {"contato4Whatsapp"       , "A1_CTWAT04", "B"})
	aAdd(aMapa, {"contato4Email"          , "A1_CTEML04", "C"})
	aAdd(aMapa, {"vendedorChave"          , "A1_VEND"   , "R"})
	aAdd(aMapa, {"tabelaPrecoChave"       , "A1_TABELA" , "R"})
	aAdd(aMapa, {"condicaoPagamentoChave" , "A1_COND"   , "R"})
	aAdd(aMapa, {"limiteCredito"          , "A1_LC"     , "N"})
	aAdd(aMapa, {"vencimentoLimite"       , "A1_VENCLC" , "D"})
	aAdd(aMapa, {"latitude"               , "A1_XLAT"   , "C"})
	aAdd(aMapa, {"longitude"              , "A1_XLNG"   , "C"})
	// CNAE principal ja com a mascara do CC3_COD ("4639-7/01"); precisa existir na CC3
	aAdd(aMapa, {"cnae"                   , "A1_CNAE"   , "C"})

Return aMapa

/*/{Protheus.doc} BJCposCli
Converte o item da plataforma nos campos da SA1 pelo de-para (BJMapaCli).
Campo que nao veio, ou que nao existe neste dicionario, e ignorado. Precisa da
SA1 aberta (FieldPos).
@type    Static Function
@author  Ricardo P Sotomayor
@since   06/11/2026
@param   oAlt  , object, Item devolvido pela API (clientes/alteracoes)
@param   aMapa , array , De-para (BJMapaCli)
@return  array, Campos no formato do FWMVCRotAuto {campo, valor, Nil}
/*/
Static Function BJCposCli(oAlt, aMapa)

	Local aCampos := {}
	Local cTexto  := ""
	Local xValor  := Nil
	Local nX      := 0

	For nX := 1 To Len(aMapa)

		xValor := oAlt:GetJsonObject(aMapa[nX][1])

		// Campo que nao veio, ou que nao existe neste dicionario, e ignorado
		If xValor == Nil .Or. SA1->(FieldPos(aMapa[nX][2])) == 0
			Loop
		EndIf

		Do Case
			Case aMapa[nX][3] == "N"
				If ValType(xValor) == "N"
					aAdd(aCampos, {aMapa[nX][2], xValor, Nil})
				EndIf

			Case aMapa[nX][3] == "R"
				// A referencia volta como a chave de integracao que saiu daqui
				// ("01-000234" ou "-000234"). A SA1 guarda so o codigo, sem filial
				// e sem hifen.
				cTexto := AllTrim(cValToChar(xValor))
				cTexto := SubStr(cTexto, At("-", cTexto) + 1)
				aAdd(aCampos, {aMapa[nX][2], PadR(cTexto, TamSX3(aMapa[nX][2])[1]), Nil})

			Case aMapa[nX][3] == "T"
				cTexto := Lower(AllTrim(cValToChar(xValor)))
				Do Case
					Case cTexto == "cliente"
						aAdd(aCampos, {aMapa[nX][2], "1", Nil})
					Case cTexto == "comprador"
						aAdd(aCampos, {aMapa[nX][2], "2", Nil})
					Case cTexto == "financeiro"
						aAdd(aCampos, {aMapa[nX][2], "3", Nil})
					Case cTexto == "geral"
						aAdd(aCampos, {aMapa[nX][2], "4", Nil})
					Otherwise
						aAdd(aCampos, {aMapa[nX][2], "", Nil})
				EndCase

			Case aMapa[nX][3] == "B"
				// A API manda true/false; a SA1 guarda 1=Sim;2=Nao
				If ValType(xValor) == "L"
					If xValor
						aAdd(aCampos, {aMapa[nX][2], "1", Nil})
					Else
						aAdd(aCampos, {aMapa[nX][2], "2", Nil})
					EndIf
				EndIf

			Case aMapa[nX][3] == "D"
				// A API devolve ISO 8601: "2026-08-26T00:00:00.000Z"
				If ValType(xValor) == "C" .And. Len(AllTrim(xValor)) >= 10
					aAdd(aCampos, {aMapa[nX][2], SToD(StrTran(SubStr(AllTrim(xValor), 1, 10), "-", "")), Nil})
				EndIf

			Otherwise
				aAdd(aCampos, {aMapa[nX][2], AllTrim(cValToChar(xValor)), Nil})
		EndCase

	Next nX

Return aCampos

/*/{Protheus.doc} BJCliIgual
Confere se a SA1 posicionada ja tem os valores da alteracao. Texto e comparado
no tamanho do campo, que e como fica gravado.
@type    Static Function
@author  Ricardo P Sotomayor
@since   14/12/2026
@param   aCampos, array  , {{campo, valor, Nil}, ...} montado pelo BJCposCli
@param   lMaiusc, logical, .T. ignora maiuscula/minuscula (o ERP grava em maiuscula)
@return  logical, .T. quando todos os campos conferem
/*/
Static Function BJCliIgual(aCampos, lMaiusc)

	Local lRet   := .T.
	Local nX     := 0
	Local xAtual := Nil
	Local xNovo  := Nil

	For nX := 1 To Len(aCampos)

		xAtual := SA1->(FieldGet(FieldPos(aCampos[nX][1])))
		xNovo  := aCampos[nX][2]

		If ValType(xAtual) == "N" .And. ValType(xNovo) == "C"
			xNovo := Val(xNovo)
		EndIf

		If ValType(xAtual) == "C" .And. ValType(xNovo) == "C"
			xAtual := AllTrim(xAtual)
			xNovo  := AllTrim(SubStr(xNovo, 1, TamSX3(aCampos[nX][1])[1]))

			If lMaiusc
				xAtual := Upper(xAtual)
				xNovo  := Upper(xNovo)
			EndIf
		EndIf

		If ValType(xAtual) != ValType(xNovo)
			lRet := .F.
		ElseIf !(xAtual == xNovo)
			lRet := .F.
		EndIf

	Next nX

Return lRet

/*/{Protheus.doc} BJMantERP
Tira da alteracao os campos que a SA1 posicionada ja tem preenchidos com outro
conteudo, para que o ERP prevaleca (decisao do usuario, 15/12/2026, nas
alteracoes antigas refeitas da SZZ). Comparacao sem maiuscula/minuscula e sem
pontuacao: "9411-1-00" e "9411-1/00" sao o mesmo valor, e o campo segue para
gravar no formato da plataforma. Em A1_XLAT/A1_XLNG, "0" conta como vazio.
@type    Static Function
@author  Ricardo P Sotomayor
@since   15/12/2026
@param   aCampos , array    , {{campo, valor, Nil}, ...} montado pelo BJCposCli
@param   cMantido, character, [Referencia] Recebe os campos mantidos do ERP, separados por espaco
@return  array, aCampos sem os campos mantidos do ERP
/*/
Static Function BJMantERP(aCampos, cMantido)

	Local aRet   := {}
	Local nX     := 0
	Local cCampo := ""
	Local xAtual := Nil
	Local xNovo  := Nil
	Local lVazio := .F.
	Local lMesmo := .F.

	For nX := 1 To Len(aCampos)

		cCampo := aCampos[nX][1]
		xAtual := SA1->(FieldGet(FieldPos(cCampo)))
		xNovo  := aCampos[nX][2]

		lVazio := Empty(xAtual)
		If ValType(xAtual) == "C" .And. (cCampo == "A1_XLAT" .Or. cCampo == "A1_XLNG")
			lVazio := (Val(AllTrim(xAtual)) == 0)
		EndIf

		If ValType(xAtual) == "N" .And. ValType(xNovo) == "C"
			xNovo := Val(xNovo)
		EndIf

		If ValType(xAtual) == "C" .And. ValType(xNovo) == "C"
			lMesmo := (BJSemPont(xAtual) == BJSemPont(SubStr(xNovo, 1, TamSX3(cCampo)[1])))
		ElseIf ValType(xAtual) == ValType(xNovo)
			lMesmo := (xAtual == xNovo)
		Else
			lMesmo := .F.
		EndIf

		If lVazio .Or. lMesmo
			aAdd(aRet, aCampos[nX])
		Else
			cMantido += " " + cCampo
		EndIf

	Next nX

Return aRet

/*/{Protheus.doc} BJSemPont
Texto para comparar sem pontuacao: sem espacos nas pontas, em maiuscula e sem
hifen, barra, ponto e espaco.
@type    Static Function
@author  Ricardo P Sotomayor
@since   15/12/2026
@param   cTexto, character, Texto original
@return  character, Texto normalizado
/*/
Static Function BJSemPont(cTexto)

	Local cRet := Upper(AllTrim(cTexto))

	cRet := StrTran(cRet, "-", "")
	cRet := StrTran(cRet, "/", "")
	cRet := StrTran(cRet, ".", "")
	cRet := StrTran(cRet, " ", "")

Return cRet

/*/{Protheus.doc} BJInclCli
Inclui na SA1 (CRMA980) um cliente criado na plataforma e devolve a ela a chave
de integracao e o codigoErp (decisao de 06/11/2026: o ID da plataforma so
trafega na inclusao; a partir dai a ligacao e pela chave do ERP).
Fluxo, de cima para baixo:
1. valida o item (id, clienteId, CNPJ/CPF);
2. se a SZZ ja tem a mensagem executada, a SA1 esta certa: so falta confirmar;
3. enfileira a mensagem na SZZ (REQ-001);
4. recusa CNPJ/CPF que ja existe na SA1 (nao duplica cadastro);
5. reserva o codigo (GetSXENum), monta os campos e grava pelo CRMA980,
   marcando a mensagem executada na mesma transacao (CON-001) e guardando a
   chave gerada em ZZ_CHVDES;
6. confirma na plataforma: PATCH .../aplicada com {chave, codigoErp}.
Sem a confirmacao o item volta no ciclo seguinte e cai no passo 2, sem incluir
de novo.
@type    Static Function
@author  Ricardo P Sotomayor
@since   06/11/2026
@param   oAlt   , object   , Item da API com operacao = incluir
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJInclCli(oAlt, aTotal, cSeqMae)

	Local cIdPlat   := AllTrim(cValToChar(oAlt:GetJsonObject("id")))
	Local cIdCli    := AllTrim(cValToChar(oAlt:GetJsonObject("clienteId")))
	Local cCgc      := ""
	Local cCod      := ""
	Local cLoja     := ""
	Local cChave    := ""
	Local cCodErp   := ""
	Local cSeq      := ""
	Local nRecSZZ   := 0
	Local nTamSeq   := TamSX3("ZZ_SEQUEN")[1]
	Local nTamLoj   := TamSX3("A1_LOJA")[1]
	Local lJaInclu  := .F.
	Local lOk       := .F.
	Local lReserva  := .F.
	Local cErro     := ""
	Local cQuery    := ""
	Local cAlias    := ""
	Local oStmt     := Nil
	Local aCampos   := {}
	Local aErroMVC  := {}
	Local aLog      := {}
	Local cMun      := ""
	Local cEst      := ""
	Local cCodMun   := ""
	Local nX        := 0
	Local oModel    := Nil
	Local oErrExec  := Nil
	Local bErro     := Nil
	Local oBody     := Nil
	Local cResp     := ""
	Local cErroHttp := ""
	Local nHttp     := 0

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	If Empty(cIdPlat) .Or. Empty(cIdCli)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Inclusao de cliente sem id ou sem clienteId. Ignorada.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	// Mensagens desta inclusao na SZZ (a plataforma devolve o mesmo id ate a confirmacao).
	// Alguma executada: o cliente ja esta na SA1 e a chave esta em ZZ_CHVDES.
	cQuery := "SELECT SZZ.R_E_C_N_O_ AS REC, SZZ.ZZ_STATUS, SZZ.ZZ_CHVDES "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_ENTID   = ? "
	cQuery += "   AND SZZ.ZZ_CHVORI  = ? "
	cQuery += "   AND SZZ.ZZ_TIPO    = ? "
	cQuery += " ORDER BY SZZ.R_E_C_N_O_ DESC "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR("clientes-alteracoes", TamSX3("ZZ_ENTID")[1]))
	oStmt:SetString(3, PadR(cIdPlat, TamSX3("ZZ_CHVORI")[1]))
	oStmt:SetString(4, "E")   // entrada: plataforma -> ERP

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		If (cAlias)->ZZ_STATUS == "2"
			lJaInclu := .T.
			cChave   := AllTrim((cAlias)->ZZ_CHVDES)
		ElseIf nRecSZZ == 0
			nRecSZZ := (cAlias)->REC
		EndIf
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	dbSelectArea("SZZ")

	If !lJaInclu .And. nRecSZZ > 0

		// Tentativa repetida: reabre a mesma linha com o payload de agora
		SZZ->(dbGoTo(nRecSZZ))

		If RecLock("SZZ", .F.)
			cSeq := SZZ->ZZ_SEQUEN
			SZZ->ZZ_STATUS := "1"   // pendente
			SZZ->ZZ_JSON   := oAlt:ToJson()
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 1: mensagem reaberta"
			SZZ->(MsUnlock())
		Else
			cErro := "Nao foi possivel reabrir a mensagem na fila (SZZ)."
		EndIf

	EndIf

	If !lJaInclu .And. nRecSZZ == 0

		// Proxima sequencia da SZZ: MAX()+1 da filial, como nas demais mensagens
		cQuery := "SELECT MAX(ZZ_SEQUEN) AS MAXSEQ "
		cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
		cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SZZ.ZZ_FILIAL  = ? "

		oStmt := FWExecStatement():New(ChangeQuery(cQuery))
		oStmt:SetString(1, xFilial("SZZ"))
		cAlias := oStmt:OpenAlias()

		If (cAlias)->(!Eof()) .And. !Empty((cAlias)->MAXSEQ)
			cSeq := Soma1(PadL(AllTrim((cAlias)->MAXSEQ), nTamSeq, "0"))
		Else
			cSeq := StrZero(1, nTamSeq)
		EndIf

		(cAlias)->(dbCloseArea())
		oStmt:Destroy()

		dbSelectArea("SZZ")

		If RecLock("SZZ", .T.)
			SZZ->ZZ_FILIAL := xFilial("SZZ")
			SZZ->ZZ_CODIGO := cSeqMae
			SZZ->ZZ_SEQUEN := cSeq
			SZZ->ZZ_TIPO   := "E"
			SZZ->ZZ_ENTID  := "clientes-alteracoes"
			SZZ->ZZ_CHVORI := cIdPlat
			SZZ->ZZ_VERBO  := "GET"
			SZZ->ZZ_STATUS := "1"   // pendente
			SZZ->ZZ_HTTP   := 0
			SZZ->ZZ_JSON   := oAlt:ToJson()
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 1: mensagem criada (inclusao)"
			SZZ->ZZ_DTCRIA := Date()
			SZZ->ZZ_HRCRIA := Time()
			SZZ->(MsUnlock())
			nRecSZZ := SZZ->(Recno())
		Else
			cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
		EndIf

	EndIf

	// CNPJ/CPF: so digitos. Sem ele nao ha como saber se o cliente ja existe no ERP,
	// e incluir as cegas duplicaria o cadastro.
	If !lJaInclu .And. Empty(cErro)

		cCgc := AllTrim(cValToChar(oAlt:GetJsonObject("cnpjCpf")))
		cCgc := StrTran(StrTran(StrTran(StrTran(cCgc, ".", ""), "-", ""), "/", ""), " ", "")

		dbSelectArea("SA1")
		SA1->(dbSetOrder(3))   // A1_FILIAL + A1_CGC

		If Empty(cCgc)
			cErro := "Cliente da plataforma sem CNPJ/CPF. Nao e incluido no ERP sem ele."
		ElseIf SA1->(dbSeek(xFilial("SA1") + PadR(cCgc, TamSX3("A1_CGC")[1])))
			cErro := "CNPJ/CPF " + cCgc + " ja existe na SA1 (cliente " + AllTrim(SA1->A1_COD) + "/" + AllTrim(SA1->A1_LOJA) + "). " + ;
				"Vincule o cadastro existente em vez de incluir outro."
		EndIf

		SA1->(dbSetOrder(1))

	EndIf

	// Campos: os do de-para, mais os que a plataforma nao guarda e a SA1 exige.
	// Padroes (ajustar ao cliente): tipo de cliente MV_BJCLITP (padrao "F", consumidor final);
	// pais Brasil (A1_PAIS 105 / A1_CODPAIS 01058); codigo do municipio pela CC2 (nome + UF).
	If !lJaInclu .And. Empty(cErro)

		aCampos := BJCposCli(oAlt, BJMapaCli())

		If Len(aCampos) == 0
			cErro := "Inclusao sem nenhum campo reconhecido no de-para."
		EndIf

	EndIf

	If !lJaInclu .And. Empty(cErro)

		cMun := Upper(AllTrim(cValToChar(oAlt:GetJsonObject("municipio"))))
		cEst := Upper(AllTrim(cValToChar(oAlt:GetJsonObject("uf"))))

		If !Empty(cMun) .And. !Empty(cEst)
			cQuery := "SELECT CC2.CC2_CODMUN "
			cQuery += "  FROM " + RetSqlName("CC2") + " CC2 "
			cQuery += " WHERE CC2.D_E_L_E_T_ = ' ' "
			cQuery += "   AND CC2.CC2_FILIAL = ? "
			cQuery += "   AND CC2.CC2_EST    = ? "
			cQuery += "   AND UPPER(CC2.CC2_MUN) = ? "

			oStmt := FWExecStatement():New(ChangeQuery(cQuery))
			oStmt:SetString(1, xFilial("CC2"))
			oStmt:SetString(2, cEst)
			oStmt:SetString(3, cMun)
			cAlias := oStmt:OpenAlias()

			If (cAlias)->(!Eof())
				cCodMun := AllTrim((cAlias)->CC2_CODMUN)
			EndIf

			(cAlias)->(dbCloseArea())
			oStmt:Destroy()
		EndIf

		If Len(cCgc) == 11
			aAdd(aCampos, {"A1_PESSOA", "F", Nil})
		Else
			aAdd(aCampos, {"A1_PESSOA", "J", Nil})
		EndIf

		aAdd(aCampos, {"A1_TIPO"   , PadR(SuperGetMV("MV_BJCLITP", .F., "F"), TamSX3("A1_TIPO")[1]), Nil})
		aAdd(aCampos, {"A1_PAIS"   , "105"  , Nil})
		aAdd(aCampos, {"A1_CODPAIS", "01058", Nil})

		If !Empty(cCodMun)
			aAdd(aCampos, {"A1_COD_MUN", cCodMun, Nil})
		EndIf

		// Codigo reservado antes; confirmado so se a gravacao der certo (senao volta ao contador)
		cCod     := GetSXENum("SA1", "A1_COD")
		lReserva := .T.
		cLoja    := StrZero(1, nTamLoj)

		aAdd(aCampos, {"A1_COD" , cCod , Nil})
		aAdd(aCampos, {"A1_LOJA", cLoja, Nil})

		cChave  := AllTrim(xFilial("SA1")) + "-" + AllTrim(cCod) + "-" + AllTrim(cLoja)
		cCodErp := AllTrim(cCod) + AllTrim(cLoja)

		SZZ->(dbGoTo(nRecSZZ))
		If RecLock("SZZ", .F.)
			SZZ->ZZ_RETORN := "[" + DToC(Date()) + " " + Time() + "] Etapa 2: incluindo " + cChave + " com " + cValToChar(Len(aCampos)) + " campo(s)"
			SZZ->(MsUnlock())
		EndIf

		bErro := ErrorBlock({|e| Break(e)})

		Begin Transaction

			Begin Sequence

				oModel := FWLoadModel("CRMA980")

				If oModel == Nil
					cErro := "Nao foi possivel carregar o modelo CRMA980. Confira se MV_MVCSA1 esta ligado."
					Break
				EndIf

				lOk := FWMVCRotAuto(oModel, "SA1", MODEL_OPERATION_INSERT, {{"SA1MASTER", aCampos}}, .F., .T.)

				If lMsErroAuto
					lOk  := .F.
					aLog := GetAutoGRLog()
					For nX := 1 To Len(aLog)
						cErro += AllTrim(StrTran(StrTran(aLog[nX], Chr(13), " "), Chr(10), " ")) + " | "
					Next nX
				EndIf

				// Recusa de validacao do modelo (campo obrigatorio etc.) pode nao chegar ao log
				// da rotina automatica. [4] campo, [6] mensagem, [7] solucao, [8] valor.
				If !lOk .And. Empty(cErro)
					aErroMVC := oModel:GetErrorMessage()
					If ValType(aErroMVC) == "A" .And. Len(aErroMVC) >= 6 .And. !Empty(aErroMVC[6])
						If !Empty(aErroMVC[4])
							cErro += "Campo " + AllTrim(cValToChar(aErroMVC[4])) + ": "
						EndIf
						cErro += AllTrim(cValToChar(aErroMVC[6]))
						If Len(aErroMVC) >= 7 .And. !Empty(aErroMVC[7])
							cErro += " Solucao: " + AllTrim(cValToChar(aErroMVC[7]))
						EndIf
					EndIf
				EndIf

				If !lOk .And. Empty(cErro)
					cErro := "CRMA980 recusou a inclusao sem detalhamento."
				EndIf

			Recover Using oErrExec

				lOk := .F.

				If Empty(cErro)
					cErro := "Erro nao tratado ao incluir o cliente pelo CRMA980."
					If ValType(oErrExec) == "O"
						cErro += " " + AllTrim(oErrExec:Description)
					EndIf
				EndIf

			End Sequence

			ErrorBlock(bErro)

			If oModel != Nil
				oModel:DeActivate()
				oModel:Destroy()
			EndIf

			If lOk

				SZZ->(dbGoTo(nRecSZZ))

				If RecLock("SZZ", .F.)
					SZZ->ZZ_STATUS := "2"   // executada
					SZZ->ZZ_HTTP   := 0
					SZZ->ZZ_DTEXEC := Date()
					SZZ->ZZ_HREXEC := Time()
					SZZ->ZZ_RETORN := "Cliente " + cChave + " incluido por CRMA980."
					SZZ->ZZ_CHVDES := cChave
					SZZ->(MsUnlock())
				Else
					lOk   := .F.
					cErro := "Cliente incluido, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf

			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

		If lReserva
			If lOk
				ConfirmSX8()
			Else
				RollBackSX8()
			EndIf
		EndIf

	EndIf

	// Nunca confirmar na plataforma o que nao se sabe gravado
	If !lJaInclu .And. !lOk .And. Empty(cErro)
		cErro := "Inclusao sem confirmacao de gravacao na SA1."
	EndIf

	// Falha em qualquer etapa acima: a mensagem fica com erro na SZZ, visivel no monitor
	If !Empty(cErro)

		cErro := SubStr(StrTran(StrTran(cErro, Chr(13), " "), Chr(10), " "), 1, 400)

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Inclusao de cliente " + cIdPlat + ": " + cErro, 0, 0, {})

		If nRecSZZ > 0
			SZZ->(dbGoTo(nRecSZZ))
			If RecLock("SZZ", .F.)
				SZZ->ZZ_STATUS := "3"   // erro
				SZZ->ZZ_HTTP   := 0
				SZZ->ZZ_DTEXEC := Date()
				SZZ->ZZ_HREXEC := Time()
				SZZ->ZZ_RETORN := cErro
				SZZ->(MsUnlock())
			EndIf
		EndIf

		aTotal[4] += 1
		Return Nil

	EndIf

	// Incluido (agora ou num ciclo anterior): devolve a chave e o codigoErp. A plataforma
	// recusa a confirmacao sem os dois (400) e chave que ja e de outro cliente (409).
	// Se esta chamada falhar, a SZZ ja esta executada e o proximo ciclo so confirma.
	If Empty(cChave)
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Inclusao " + cIdPlat + ": mensagem executada sem chave em ZZ_CHVDES. Confirme a mao.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	If Empty(cCodErp)
		// Ciclo seguinte a uma queda: codigoErp = codigo + loja da chave "FILIAL-COD-LOJA"
		cCodErp := SubStr(cChave, At("-", cChave) + 1)
		cCodErp := StrTran(cCodErp, "-", "")
	EndIf

	oBody := JsonObject():New()
	oBody["chave"]     := cChave
	oBody["codigoErp"] := cCodErp

	If U_BJHTTP("PATCH", "/integracao/clientes/alteracoes/" + cIdPlat + "/aplicada", oBody:ToJson(), @cResp, @nHttp, @cErroHttp)
		aTotal[2] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar a inclusao " + cIdPlat + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

// ===========================================================================
// FORNECEDORES CADASTRADOS NA CENTRAL DE NOTAS (SA2)
// ===========================================================================

/*/{Protheus.doc} BJLeForn
Le na plataforma os fornecedores cadastrados pela Central de Notas a partir
do XML (12/12/2026) e inclui cada um na SA2.
A plataforma mantem o fornecedor na fila ate a confirmacao ou o erro, entao o
GET e a fonte de cada ciclo. A inclusao procura antes o CNPJ/CPF na SA2: um
fornecedor incluido aqui cuja confirmacao se perdeu volta no ciclo seguinte e
so tem a chave devolvida, sem duplicar.
@type    Static Function
@author  Ricardo P Sotomayor
@since   12/12/2026
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJLeForn(aTotal, cSeqMae)

	Local cRota  := "/integracao/fornecedores/pendentes"
	Local cResp  := ""
	Local cErro  := ""
	Local nHttp  := 0
	Local nX     := 0
	Local oJson  := Nil
	Local aDados := {}

	If !U_BJHTTP("GET", cRota + "?pageSize=100&page=1", "", @cResp, @nHttp, @cErro)

		If nHttp == 404
			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Rota " + cRota + " ainda nao existe na API. " + ;
				"Retorno de fornecedor ignorado neste ciclo.", 0, 0, {})
		Else
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar fornecedores pendentes: " + cErro, 0, 0, {})
			aTotal[4] += 1
		EndIf

		Return Nil

	EndIf

	oJson := JsonObject():New()

	If oJson:FromJson(cResp) != Nil
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar fornecedores pendentes.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	aDados := oJson:GetJsonObject("data")

	If ValType(aDados) != "A"
		aDados := {}
	EndIf

	For nX := 1 To Len(aDados)
		aTotal[1] += 1
		BJInclFor(aDados[nX], @aTotal, cSeqMae)
	Next nX

Return Nil

/*/{Protheus.doc} BJInclFor
Inclui na SA2 um fornecedor cadastrado pela Central de Notas e confirma na
plataforma com a chave e o codigo. Fluxo:
1. valida o item e poe a mensagem na SZZ (REQ-001);
2. CNPJ/CPF ja na SA2: so devolve a chave do existente;
3. senao, codigo e loja como no modelo COMXI010 - outra filial do mesmo CNPJ
   (mesma raiz de 8 digitos) entra como nova loja do codigo dela; CNPJ novo
   recebe codigo do ERP (GetSXENum, decisao do usuario de 12/12/2026) e loja
   inicial;
4. MATA020 e marcacao da mensagem na mesma transacao (CON-001);
5. PATCH .../pendentes/{id} com chave e codigoErp, ou .../pendentes/{id}/erro,
   sempre com o alteradoEm lido.
@type    Static Function
@author  Ricardo P Sotomayor
@since   12/12/2026
@param   oItem  , object   , Item de /integracao/fornecedores/pendentes
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJInclFor(oItem, aTotal, cSeqMae)

	Local cRota     := "/integracao/fornecedores/pendentes/"
	Local cIdPlat   := ""
	Local cAltEm    := ""
	Local cCgc      := ""
	Local cNome     := ""
	Local cFant     := ""
	Local cCodMun   := ""
	Local cEst      := ""
	Local cFone     := ""
	Local cTexto    := ""
	Local cCod      := ""
	Local cLoja     := ""
	Local cChave    := ""
	Local cCodErp   := ""
	Local cSeq      := ""
	Local cErro     := ""
	Local cResp     := ""
	Local cErroHttp := ""
	Local cQuery    := ""
	Local cAlias    := ""
	Local nHttp     := 0
	Local lOk       := .F.
	Local lReserva  := .F.
	Local aSa2      := {}
	Local oStmt     := Nil
	Local oBody     := Nil

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oItem) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Fornecedor com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	cIdPlat := BJJsTxt(oItem, "id")                                           // id na plataforma
	cAltEm  := BJJsTxt(oItem, "alteradoEm")                                   // versao lida
	cCgc    := BJJsTxt(oItem, "cnpjCpf")                                      // A2_CGC (so digitos)
	cNome   := BJJsTxt(oItem, "razaoSocial")                                  // A2_NOME

	If Empty(cIdPlat) .Or. Empty(cAltEm)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Fornecedor sem id ou sem versao. Ignorado.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	cSeq := U_BJENFILA("E", "fornecedores", cIdPlat, "GET", oItem:ToJson(), cSeqMae)

	If Empty(cSeq)
		cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
	EndIf

	If Empty(cErro) .And. (Empty(cCgc) .Or. Empty(cNome))
		cErro := "Fornecedor sem CNPJ/CPF ou sem razao social."
	EndIf

	// Ja existe na SA2 com este CNPJ/CPF (cadastrado a mao, ou incluido num
	// ciclo cuja confirmacao se perdeu): devolve a chave dele, sem duplicar.
	// PadR: sem ele, um CPF acharia o CNPJ que comeca com os mesmos digitos.
	If Empty(cErro)

		dbSelectArea("SA2")
		SA2->(dbSetOrder(3))   // A2_FILIAL + A2_CGC

		If SA2->(dbSeek(xFilial("SA2") + PadR(cCgc, TamSX3("A2_CGC")[1])))
			// Mesmo formato da varredura (U_BJMAPFOR no BJPLA003), que a API compara
			cChave  := SA2->A2_FILIAL + "-" + SA2->A2_COD + "-" + SA2->A2_LOJA
			cCodErp := AllTrim(SA2->A2_COD + SA2->A2_LOJA)
			U_BJGRAVA(cSeqMae, cSeq, "2", 0, "Fornecedor " + cCodErp + " ja existia na SA2 com este CNPJ/CPF.", cChave)
		EndIf

	EndIf

	If Empty(cErro) .And. Empty(cChave)

		// Codigo e loja. CNPJ com a raiz de outro fornecedor = outra filial
		// dele: mesmo codigo, proxima loja (como o modelo COMXI010).
		If Len(cCgc) == 14
			cQuery := "SELECT SA2.A2_COD, MAX(SA2.A2_LOJA) AS LOJA "
			cQuery += "  FROM " + RetSqlName("SA2") + " SA2 "
			cQuery += " WHERE SA2.D_E_L_E_T_ = ' ' "
			cQuery += "   AND SA2.A2_FILIAL = ? "
			cQuery += "   AND SUBSTRING(SA2.A2_CGC, 1, 8) = ? "
			cQuery += " GROUP BY SA2.A2_COD "
			cQuery += " ORDER BY SA2.A2_COD "

			oStmt := FWExecStatement():New(ChangeQuery(cQuery))
			oStmt:SetString(1, xFilial("SA2"))
			oStmt:SetString(2, SubStr(cCgc, 1, 8))
			cAlias := oStmt:OpenAlias()

			If (cAlias)->(!Eof())
				cCod  := (cAlias)->A2_COD
				cLoja := Soma1((cAlias)->LOJA)
			EndIf

			(cAlias)->(dbCloseArea())
			oStmt:Destroy()
		EndIf

		If Empty(cCod)
			// Codigo reservado antes; confirmado so se a gravacao der certo (senao volta ao contador)
			cCod     := GetSXENum("SA2", "A2_COD")
			lReserva := .T.
			cLoja    := StrZero(1, TamSX3("A2_LOJA")[1])
		EndIf

		cEst    := Upper(BJJsTxt(oItem, "uf"))
		cCodMun := BJJsTxt(oItem, "codigoMunicipio")                          // IBGE, 7 digitos
		cFone   := BJJsTxt(oItem, "telefone")                                 // DDD + numero, so digitos
		cFant   := BJJsTxt(oItem, "nomeFantasia")

		If Empty(cFant)
			cFant := cNome
		EndIf

		// Mapeamento do item da fila -> SA2
		aAdd(aSa2, {"A2_COD"   , cCod                        , Nil})          // codigo do ERP
		aAdd(aSa2, {"A2_LOJA"  , cLoja                       , Nil})          // loja
		aAdd(aSa2, {"A2_NOME"  , BJTxtSA2(cNome, "A2_NOME")  , Nil})          // razaoSocial  -> A2_NOME
		aAdd(aSa2, {"A2_NREDUZ", BJTxtSA2(cFant, "A2_NREDUZ"), Nil})          // nomeFantasia -> A2_NREDUZ (razao se vazio)
		aAdd(aSa2, {"A2_CGC"   , cCgc                        , Nil})          // cnpjCpf      -> A2_CGC

		If Len(cCgc) == 11
			aAdd(aSa2, {"A2_TIPO", "F", Nil})                                 // 11 digitos   -> pessoa fisica
		Else
			aAdd(aSa2, {"A2_TIPO", "J", Nil})                                 // 14 digitos   -> juridica
		EndIf

		cTexto := BJJsTxt(oItem, "endereco")
		If !Empty(cTexto)
			aAdd(aSa2, {"A2_END", BJTxtSA2(cTexto, "A2_END"), Nil})           // endereco ("RUA, NRO") -> A2_END
		EndIf

		cTexto := BJJsTxt(oItem, "complemento")
		If !Empty(cTexto) .And. SA2->(FieldPos("A2_COMPLEM")) > 0
			aAdd(aSa2, {"A2_COMPLEM", BJTxtSA2(cTexto, "A2_COMPLEM"), Nil})   // complemento -> A2_COMPLEM
		EndIf

		cTexto := BJJsTxt(oItem, "bairro")
		If !Empty(cTexto)
			aAdd(aSa2, {"A2_BAIRRO", BJTxtSA2(cTexto, "A2_BAIRRO"), Nil})     // bairro -> A2_BAIRRO
		EndIf

		// UF antes do municipio: o gatilho do A2_COD_MUN le o A2_EST
		If !Empty(cEst)
			aAdd(aSa2, {"A2_EST", cEst, Nil})                                 // uf -> A2_EST
		EndIf

		If Len(cCodMun) == 7 .And. SA2->(FieldPos("A2_COD_MUN")) > 0
			aAdd(aSa2, {"A2_COD_MUN", SubStr(cCodMun, 3, 5), Nil})            // IBGE sem a UF -> A2_COD_MUN
		EndIf

		cTexto := BJJsTxt(oItem, "municipio")
		If !Empty(cTexto)
			aAdd(aSa2, {"A2_MUN", BJTxtSA2(cTexto, "A2_MUN"), Nil})           // municipio -> A2_MUN
		EndIf

		cTexto := BJJsTxt(oItem, "cep")
		If !Empty(cTexto)
			aAdd(aSa2, {"A2_CEP", cTexto, Nil})                               // cep -> A2_CEP
		EndIf

		cTexto := BJJsTxt(oItem, "inscricaoEstadual")
		If !Empty(cTexto)
			aAdd(aSa2, {"A2_INSCR", BJTxtSA2(cTexto, "A2_INSCR"), Nil})       // inscricaoEstadual (ou ISENTO) -> A2_INSCR
		EndIf

		If Len(cFone) >= 10 .And. SA2->(FieldPos("A2_DDD")) > 0
			aAdd(aSa2, {"A2_DDD", SubStr(cFone, 1, 2), Nil})                  // 2 primeiros digitos -> A2_DDD
			aAdd(aSa2, {"A2_TEL", SubStr(cFone, 3) , Nil})                    // resto -> A2_TEL
		ElseIf !Empty(cFone)
			aAdd(aSa2, {"A2_TEL", cFone, Nil})                                // telefone -> A2_TEL
		EndIf

		cTexto := Lower(BJJsTxt(oItem, "email"))
		If !Empty(cTexto) .And. SA2->(FieldPos("A2_EMAIL")) > 0
			aAdd(aSa2, {"A2_EMAIL", SubStr(cTexto, 1, TamSX3("A2_EMAIL")[1]), Nil}) // email -> A2_EMAIL
		EndIf

		If SA2->(FieldPos("A2_PAIS")) > 0
			aAdd(aSa2, {"A2_PAIS", "105", Nil})                               // Brasil (como o COMXI010)
		EndIf

		If SA2->(FieldPos("A2_CODPAIS")) > 0
			aAdd(aSa2, {"A2_CODPAIS", "01058", Nil})                          // Brasil no BACEN
		EndIf

		cChave  := xFilial("SA2") + "-" + cCod + "-" + cLoja
		cCodErp := AllTrim(cCod + cLoja)

		// Gravacao e marcacao da mensagem andam juntas: se uma falha, a outra
		// volta. Nenhuma saida por Return/Exit de dentro da transacao.
		Begin Transaction

			lMsErroAuto := .F.
			MSExecAuto({|x, y| MATA020(x, y)}, aSa2, 3)

			If lMsErroAuto
				cErro := BJLogAuto()
			Else
				lOk := .T.
			EndIf

			If lOk
				If !U_BJGRAVA(cSeqMae, cSeq, "2", 0, "Fornecedor " + cCodErp + " incluido por MATA020.", cChave)
					lOk   := .F.
					cErro := "Fornecedor incluido, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf
			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

		If lReserva
			If lOk
				ConfirmSX8()
			Else
				RollBackSX8()
			EndIf
		EndIf

	EndIf

	oBody := JsonObject():New()
	oBody["alteradoEm"] := cAltEm

	// Recusa: a mensagem fica com erro na SZZ e a plataforma mostra o motivo
	// no documento ("Recusado pelo ERP"), com o botao de reenviar.
	If !Empty(cErro)

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Fornecedor " + cIdPlat + ": " + cErro, 0, 0, {})

		If !Empty(cSeq)
			U_BJGRAVA(cSeqMae, cSeq, "3", 0, cErro, "")
		EndIf

		oBody["mensagem"] := SubStr(cErro, 1, 2000)

		If !U_BJHTTP("PATCH", cRota + cIdPlat + "/erro", oBody:ToJson(), @cResp, @nHttp, @cErroHttp) .And. nHttp != 409
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao devolver o erro do fornecedor " + cIdPlat + ;
				" (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		EndIf

		aTotal[4] += 1
		Return Nil

	EndIf

	// Incluido (ou ja existente): a plataforma passa a usar a chave daqui e
	// libera as amarracoes deste fornecedor para a SA5. 409 = o cadastro
	// mudou na tela depois da leitura: volta no proximo ciclo e cai no
	// "ja existe" acima, sem duplicar.
	oBody["chave"]     := cChave
	oBody["codigoErp"] := cCodErp

	If U_BJHTTP("PATCH", cRota + cIdPlat, oBody:ToJson(), @cResp, @nHttp, @cErroHttp)
		aTotal[2] += 1
	ElseIf nHttp == 409
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Fornecedor " + cIdPlat + " mudou na plataforma depois da leitura. " + ;
			"Volta no proximo ciclo.", 0, 0, {})
		aTotal[3] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar o fornecedor " + cIdPlat + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

/*/{Protheus.doc} BJTxtSA2
Texto para um campo caractere da SA2: maiusculo, sem acento e no tamanho do
campo, como o modelo COMXI010 grava nome, endereco e bairro.
@type    Static Function
@author  Ricardo P Sotomayor
@since   12/12/2026
@param   cTexto, character, Texto vindo da plataforma
@param   cCampo, character, Campo de destino na SA2
@return  character, Texto pronto para o campo
/*/
Static Function BJTxtSA2(cTexto, cCampo)

Return SubStr(Upper(FwNoAccent(AllTrim(cTexto))), 1, TamSX3(cCampo)[1])

/*/{Protheus.doc} BJJsTxt
Valor texto de uma propriedade do JSON; null, ausente ou de outro tipo vira
vazio (cValToChar de Nil nao e garantido como vazio).
@type    Static Function
@author  Ricardo P Sotomayor
@since   12/12/2026
@param   oJson , object   , Objeto lido da API
@param   cNome , character, Nome da propriedade
@return  character, Texto sem espacos nas pontas
/*/
Static Function BJJsTxt(oJson, cNome)

	Local cRet   := ""
	Local xValor := oJson:GetJsonObject(cNome)

	If ValType(xValor) == "C"
		cRet := AllTrim(xValor)
	EndIf

Return cRet

// ===========================================================================
// AMARRACOES PRODUTO X FORNECEDOR (SA5) E PRODUTO X CLIENTE (SA7)
// ===========================================================================

/*/{Protheus.doc} BJLeAmarr
Le na plataforma as amarracoes feitas ou alteradas na tela (Central de Notas,
10/12/2026) e grava cada uma na SA5 ou na SA7.
A plataforma mantem o item na fila dela ate a confirmacao ou o erro, entao o
GET e a fonte de cada ciclo. A gravacao e idempotente (inclui se nao existe,
altera se existe): um item gravado aqui cuja confirmacao se perdeu volta no
ciclo seguinte e e gravado de novo com o mesmo valor - por isso nao ha a
reaplicacao a partir da SZZ que o BJLeAltCli faz.
@type    Static Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@param   cTipo  , character, "fornecedor" (SA5) ou "cliente" (SA7)
@return  Nil
/*/
Static Function BJLeAmarr(aTotal, cSeqMae, cTipo)

	Local cRota  := "/integracao/produtos-" + cTipo
	Local cResp  := ""
	Local cErro  := ""
	Local nHttp  := 0
	Local nX     := 0
	Local oJson  := Nil
	Local aDados := {}

	If !U_BJHTTP("GET", cRota + "/pendentes?pageSize=100&page=1", "", @cResp, @nHttp, @cErro)

		If nHttp == 404
			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Rota " + cRota + "/pendentes ainda nao existe na API. " + ;
				"Retorno de amarracao ignorado neste ciclo.", 0, 0, {})
		Else
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar amarracoes pendentes (" + cTipo + "): " + cErro, 0, 0, {})
			aTotal[4] += 1
		EndIf

		Return Nil

	EndIf

	oJson := JsonObject():New()

	If oJson:FromJson(cResp) != Nil
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar amarracoes pendentes (" + cTipo + ").", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	aDados := oJson:GetJsonObject("data")

	If ValType(aDados) != "A"
		aDados := {}
	EndIf

	For nX := 1 To Len(aDados)
		aTotal[1] += 1
		BJAplAmar(aDados[nX], cTipo, @aTotal, cSeqMae)
	Next nX

Return Nil

/*/{Protheus.doc} BJAplAmar
Grava uma amarracao da plataforma na SA5 (MATA061 em MVC, como o U_SDTSA5
do modelo COMXI010) ou na SA7, e confirma la com a chave do registro. Fluxo:
1. valida o item e poe a mensagem na SZZ (REQ-001);
2. confere parceiro e produto no ERP;
3. grava e marca a mensagem como executada na mesma transacao (CON-001);
4. confirma na plataforma (PATCH .../pendentes/{id}) ou devolve o erro
   (PATCH .../pendentes/{id}/erro), sempre com o alteradoEm lido.
@type    Static Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   oItem  , object   , Item de .../pendentes
@param   cTipo  , character, "fornecedor" (SA5) ou "cliente" (SA7)
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJAplAmar(oItem, cTipo, aTotal, cSeqMae)

	Local cEntid    := "produtos-" + cTipo
	Local cRota     := "/integracao/produtos-" + cTipo + "/pendentes/"
	Local cIdPlat   := ""
	Local cAltEm    := ""
	Local cParc     := ""
	Local cLoja     := ""
	Local cProd     := ""
	Local cCodPar   := ""
	Local cDesc     := ""
	Local cUmNfe    := ""
	Local cChave    := ""
	Local cSeq      := ""
	Local cErro     := ""
	Local cResp     := ""
	Local cErroHttp := ""
	Local nHttp     := 0
	Local nOpc      := 3
	Local lOk       := .F.
	Local lAchou    := .F.
	Local nRecSA5   := 0
	Local nLinha    := 0
	Local nX        := 0
	Local aErroMVC  := {}
	Local oBody     := Nil
	Local oModel    := Nil
	Local oGrid     := Nil
	Local oErrExec  := Nil
	Local bErro     := Nil

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oItem) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Amarracao com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	// Mapeamento do item da fila -> SA5/SA7. Os codigos ja vem separados da
	// chave pela plataforma; aqui so completam o tamanho do campo.
	cIdPlat := AllTrim(cValToChar(oItem:GetJsonObject("id")))                // id na plataforma
	cAltEm  := AllTrim(cValToChar(oItem:GetJsonObject("alteradoEm")))        // versao lida
	cParc   := AllTrim(cValToChar(oItem:GetJsonObject("parceiroCodigo")))    // A5_FORNECE / A7_CLIENTE
	cLoja   := AllTrim(cValToChar(oItem:GetJsonObject("parceiroLoja")))      // A5_LOJA / A7_LOJA
	cProd   := AllTrim(cValToChar(oItem:GetJsonObject("produtoCodigo")))     // A5_PRODUTO / A7_PRODUTO
	cCodPar := AllTrim(cValToChar(oItem:GetJsonObject("codigoParceiro")))    // A5_CODPRF / A7_CODCLI

	If ValType(oItem:GetJsonObject("descricao")) == "C"
		cDesc := AllTrim(oItem:GetJsonObject("descricao"))                    // A5_NOMPROD / A7_DESCCLI
	EndIf

	If ValType(oItem:GetJsonObject("unidadeNfe")) == "C"
		cUmNfe := AllTrim(oItem:GetJsonObject("unidadeNfe"))                  // A5_UMNFE
	EndIf

	If Empty(cIdPlat) .Or. Empty(cAltEm)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Amarracao sem id ou sem versao. Ignorada.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	cSeq := U_BJENFILA("E", cEntid, cIdPlat, "GET", oItem:ToJson(), cSeqMae)

	If Empty(cSeq)
		cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
	EndIf

	If Empty(cErro) .And. (Empty(cParc) .Or. Empty(cProd) .Or. Empty(cCodPar))
		cErro := "Amarracao sem parceiro, produto ou codigo do parceiro."
	EndIf

	// Parceiro e produto precisam existir no ERP
	If Empty(cErro)

		If cTipo == "fornecedor"
			cParc := PadR(cParc, TamSX3("A5_FORNECE")[1])
			cLoja := PadR(cLoja, TamSX3("A5_LOJA")[1])
			cProd := PadR(cProd, TamSX3("A5_PRODUTO")[1])

			dbSelectArea("SA2")
			SA2->(dbSetOrder(1))   // A2_FILIAL + A2_COD + A2_LOJA

			If !SA2->(dbSeek(xFilial("SA2") + cParc + cLoja))
				cErro := "Fornecedor " + AllTrim(cParc) + "/" + AllTrim(cLoja) + " nao encontrado na SA2."
			EndIf
		Else
			cParc := PadR(cParc, TamSX3("A7_CLIENTE")[1])
			cLoja := PadR(cLoja, TamSX3("A7_LOJA")[1])
			cProd := PadR(cProd, TamSX3("A7_PRODUTO")[1])

			dbSelectArea("SA1")
			SA1->(dbSetOrder(1))   // A1_FILIAL + A1_COD + A1_LOJA

			If !SA1->(dbSeek(xFilial("SA1") + cParc + cLoja))
				cErro := "Cliente " + AllTrim(cParc) + "/" + AllTrim(cLoja) + " nao encontrado na SA1."
			EndIf
		EndIf

	EndIf

	If Empty(cErro)

		dbSelectArea("SB1")
		SB1->(dbSetOrder(1))   // B1_FILIAL + B1_COD

		If !SB1->(dbSeek(xFilial("SB1") + cProd))
			cErro := "Produto " + AllTrim(cProd) + " nao encontrado na SB1."
		EndIf

	EndIf

	// Gravacao e marcacao da mensagem andam juntas: se uma falha, a outra volta.
	// Nenhuma saida por Return/Exit de dentro da transacao.
	If Empty(cErro)

		Begin Transaction

			If cTipo == "fornecedor"

				// SA5 pelo MATA061 (MVC), como o U_SDTSA5 do modelo COMXI010: o
				// cabecalho e o produto e a grade sao os fornecedores. A chave
				// unica inclui A5_CODPRF (decisao confirmada em 10/12/2026), entao
				// a linha so e reaproveitada quando fornecedor, loja e codigo batem;
				// codigo novo para o mesmo produto vira linha nova.
				nRecSA5 := BJRecSA5(cProd, "", "", "")

				If nRecSA5 > 0
					SA5->(dbGoTo(nRecSA5))
					nOpc := 4   // MODEL_OPERATION_UPDATE
				Else
					nOpc := 3   // MODEL_OPERATION_INSERT
				EndIf

				bErro := ErrorBlock({|e| Break(e)})

				Begin Sequence

					oModel := FWLoadModel("MATA061")

					If oModel == Nil
						cErro := "Nao foi possivel carregar o modelo MATA061."
						Break
					EndIf

					oModel:SetOperation(nOpc)
					oModel:Activate()

					If nOpc == 3
						oModel:SetValue("MdFieldSA5", "A5_PRODUTO", cProd)                       // produtoCodigo -> A5_PRODUTO
					EndIf

					oGrid := oModel:GetModel("MdGridSA5")

					// Procura a linha deste fornecedor/loja/codigo; sem Exit, para
					// nao sair do laco no meio (PAT do projeto).
					nLinha := 0
					nX     := 1
					While nLinha == 0 .And. nX <= oGrid:Length()
						oGrid:GoLine(nX)
						If !oGrid:IsDeleted() .And. ;
							oGrid:GetValue("A5_FORNECE") == cParc .And. ;
							oGrid:GetValue("A5_LOJA") == cLoja .And. ;
							AllTrim(oGrid:GetValue("A5_CODPRF")) == cCodPar
							nLinha := nX
						EndIf
						nX += 1
					End

					If nLinha == 0
						// Grade vazia na inclusao ja traz a linha 1 em branco
						oGrid:GoLine(1)
						If nOpc == 4 .Or. !Empty(oGrid:GetValue("A5_FORNECE"))
							oGrid:AddLine()
						EndIf
						oGrid:SetValue("A5_FORNECE", cParc)                                      // parceiroCodigo -> A5_FORNECE
						oGrid:SetValue("A5_LOJA"   , cLoja)                                      // parceiroLoja   -> A5_LOJA
						oGrid:SetValue("A5_CODPRF" , cCodPar)                                    // codigoParceiro -> A5_CODPRF
					EndIf

					If !Empty(cDesc)
						If oGrid:GetStruct():HasField("A5_NOMPROD")
							oGrid:SetValue("A5_NOMPROD", cDesc)                                  // descricao -> A5_NOMPROD
						ElseIf oModel:GetModel("MdFieldSA5"):GetStruct():HasField("A5_NOMPROD")
							oModel:SetValue("MdFieldSA5", "A5_NOMPROD", cDesc)
						EndIf
					EndIf

					If (cUmNfe == "1" .Or. cUmNfe == "2") .And. oGrid:GetStruct():HasField("A5_UMNFE")
						oGrid:SetValue("A5_UMNFE", cUmNfe)                                       // unidadeNfe -> A5_UMNFE
					EndIf

					If oModel:VldData() .And. oModel:CommitData()
						lOk := .T.
					Else
						// A recusa fica no modelo; ler antes do DeActivate().
						// [4] campo, [6] mensagem, [7] solucao.
						aErroMVC := oModel:GetErrorMessage()
						If ValType(aErroMVC) == "A" .And. Len(aErroMVC) >= 6 .And. !Empty(aErroMVC[6])
							If !Empty(aErroMVC[4])
								cErro += "Campo " + AllTrim(cValToChar(aErroMVC[4])) + ": "
							EndIf
							cErro += AllTrim(cValToChar(aErroMVC[6]))
							If Len(aErroMVC) >= 7 .And. !Empty(aErroMVC[7])
								cErro += " Solucao: " + AllTrim(cValToChar(aErroMVC[7]))
							EndIf
						EndIf
						If Empty(cErro)
							cErro := "MATA061 recusou a amarracao sem detalhamento."
						EndIf
					EndIf

				Recover Using oErrExec

					lOk := .F.

					// O Break() manual do modelo nao carregado chega sem oErrExec
					If Empty(cErro)
						cErro := "Erro nao tratado ao gravar a amarracao pelo MATA061."
						If ValType(oErrExec) == "O"
							cErro += " " + AllTrim(oErrExec:Description)
						EndIf
					EndIf

				End Sequence

				ErrorBlock(bErro)

				If oModel != Nil
					oModel:DeActivate()
					oModel:Destroy()
					oModel := Nil
				EndIf

				// A chave devolvida e a do registro gravado (X2_UNICO completo)
				If lOk
					nRecSA5 := BJRecSA5(cProd, cParc, cLoja, cCodPar)
					If nRecSA5 > 0
						SA5->(dbGoTo(nRecSA5))
						cChave := U_BJCHVSA5(SA5->A5_FILIAL, SA5->A5_FORNECE, SA5->A5_LOJA, SA5->A5_PRODUTO, ;
							SA5->A5_FABR, SA5->A5_FALOJA, SA5->A5_REFGRD, SA5->A5_CODPRF)
					Else
						lOk   := .F.
						cErro := "MATA061 confirmou, mas a amarracao nao foi encontrada na SA5."
					EndIf
				EndIf

			Else

				// SA7 por RecLock: a gravacao e de um registro so, sem rotina
				// automatica conferida nesta base para a amarracao com cliente.
				dbSelectArea("SA7")
				SA7->(dbSetOrder(1))   // A7_FILIAL + A7_CLIENTE + A7_LOJA + A7_PRODUTO
				lAchou := SA7->(dbSeek(xFilial("SA7") + cParc + cLoja + cProd))

				If RecLock("SA7", !lAchou)
					SA7->A7_FILIAL  := xFilial("SA7")
					SA7->A7_CLIENTE := cParc
					SA7->A7_LOJA    := cLoja
					SA7->A7_PRODUTO := cProd
					SA7->A7_CODCLI  := cCodPar

					If SA7->(FieldPos("A7_DESCCLI")) > 0
						SA7->A7_DESCCLI := cDesc
					EndIf

					SA7->(MsUnlock())
					lOk := .T.
				Else
					cErro := "Nao foi possivel travar a SA7 para gravar a amarracao."
				EndIf

				cChave := xFilial("SA7") + "-" + cParc + "-" + cLoja + "-" + cProd

			EndIf

			If lOk
				If !U_BJGRAVA(cSeqMae, cSeq, "2", 0, "Amarracao " + cChave + " gravada.", cChave)
					lOk   := .F.
					cErro := "Amarracao gravada, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf
			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

	EndIf

	oBody := JsonObject():New()
	oBody["alteradoEm"] := cAltEm

	// Recusa: a mensagem fica com erro na SZZ e a plataforma mostra o motivo na
	// tela - o item sai da fila la ate o usuario corrigir.
	If !Empty(cErro)

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Amarracao " + cIdPlat + ": " + cErro, 0, 0, {})

		If !Empty(cSeq)
			U_BJGRAVA(cSeqMae, cSeq, "3", 0, cErro, "")
		EndIf

		oBody["mensagem"] := SubStr(cErro, 1, 2000)

		If !U_BJHTTP("PATCH", cRota + cIdPlat + "/erro", oBody:ToJson(), @cResp, @nHttp, @cErroHttp) .And. nHttp != 409
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao devolver o erro da amarracao " + cIdPlat + ;
				" (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		EndIf

		aTotal[4] += 1
		Return Nil

	EndIf

	// Gravada: a plataforma tira o item da fila e passa a usar a chave daqui.
	// 409 = a amarracao mudou na tela depois da leitura: volta no proximo
	// ciclo com o valor novo, e a gravacao de agora e sobrescrita.
	oBody["chave"] := cChave

	If U_BJHTTP("PATCH", cRota + cIdPlat, oBody:ToJson(), @cResp, @nHttp, @cErroHttp)
		aTotal[2] += 1
	ElseIf nHttp == 409
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Amarracao " + cIdPlat + " mudou na plataforma depois da leitura. " + ;
			"Volta no proximo ciclo.", 0, 0, {})
		aTotal[3] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar a amarracao " + cIdPlat + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

/*/{Protheus.doc} BJRecSA5
Localiza a amarracao produto x fornecedor na SA5 da filial corrente. Sem
fornecedor, devolve a primeira linha do produto (diz se o MATA061 entra em
inclusao ou alteracao); com fornecedor, a linha exata de fornecedor, loja e
codigo do fornecedor (A5_CODPRF faz parte da chave unica).
@type    Static Function
@author  Ricardo P Sotomayor
@since   10/12/2026
@param   cProd  , character, A5_PRODUTO (com o tamanho do campo)
@param   cParc  , character, A5_FORNECE; vazio = qualquer fornecedor
@param   cLoja  , character, A5_LOJA
@param   cCodPar, character, A5_CODPRF
@return  numeric, R_E_C_N_O_ da SA5, ou 0 quando nao ha
/*/
Static Function BJRecSA5(cProd, cParc, cLoja, cCodPar)

	Local nRec   := 0
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	cQuery := "SELECT R_E_C_N_O_ REC "
	cQuery += "  FROM " + RetSqlName("SA5") + " SA5 "
	cQuery += " WHERE SA5.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SA5.A5_FILIAL  = ? "
	cQuery += "   AND SA5.A5_PRODUTO = ? "

	If !Empty(cParc)
		cQuery += "   AND SA5.A5_FORNECE = ? "
		cQuery += "   AND SA5.A5_LOJA    = ? "
		cQuery += "   AND SA5.A5_CODPRF  = ? "
	EndIf

	cQuery += " ORDER BY R_E_C_N_O_ "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SA5"))
	oStmt:SetString(2, cProd)

	If !Empty(cParc)
		oStmt:SetString(3, cParc)
		oStmt:SetString(4, cLoja)
		oStmt:SetString(5, PadR(cCodPar, TamSX3("A5_CODPRF")[1]))
	EndIf

	cAlias := oStmt:OpenAlias()

	If (cAlias)->(!Eof())
		nRec := (cAlias)->REC
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return nRec

// ===========================================================================
// PESO BRUTO DO PRODUTO (SB1)
// ===========================================================================

/*/{Protheus.doc} BJLePeso
Le na plataforma os produtos cujo peso bruto precisa chegar a SB1: o calculado
do CT-e e o digitado na tela (decisao do usuario, 16/12/2026).
Vem no maximo 30 por ciclo: cada item gasta uma confirmacao, e o limite da API
(60 por minuto) e dividido com orcamento, estoque e preco, que importam mais.
O resto sai nos ciclos seguintes, porque a plataforma mantem o item na fila
ate a confirmacao ou o erro.
@type    Static Function
@author  Ricardo P Sotomayor
@since   16/12/2026
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJLePeso(aTotal, cSeqMae)

	Local cRota  := "/integracao/produtos/pesos/pendentes"
	Local cResp  := ""
	Local cErro  := ""
	Local nHttp  := 0
	Local nX     := 0
	Local oJson  := Nil
	Local aDados := {}

	// Sem o campo no dicionario nao ha o que gravar: nem busca
	If SB1->(FieldPos("B1_PESBRU")) == 0
		Return Nil
	EndIf

	If !U_BJHTTP("GET", cRota + "?pageSize=30&page=1", "", @cResp, @nHttp, @cErro)

		If nHttp == 404
			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Rota " + cRota + " ainda nao existe na API. " + ;
				"Peso de produto ignorado neste ciclo.", 0, 0, {})
		Else
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar os pesos pendentes: " + cErro, 0, 0, {})
			aTotal[4] += 1
		EndIf

		Return Nil

	EndIf

	oJson := JsonObject():New()

	If oJson:FromJson(cResp) != Nil
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar os pesos pendentes.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	aDados := oJson:GetJsonObject("data")

	If ValType(aDados) != "A"
		aDados := {}
	EndIf

	For nX := 1 To Len(aDados)
		aTotal[1] += 1
		BJGrvPeso(aDados[nX], @aTotal, cSeqMae)
	Next nX

Return Nil

/*/{Protheus.doc} BJGrvPeso
Grava o peso bruto de um produto no B1_PESBRU pelo MATA010 e confirma na
plataforma com o valor que ficou na SB1. Regra:
- calculado do CT-e: so entra quando o B1_PESBRU esta zerado. Ja preenchido, o
  do ERP vale, e a confirmacao leva ele para a plataforma;
- digitado na tela: substitui o que houver.
@type    Static Function
@author  Ricardo P Sotomayor
@since   16/12/2026
@param   oItem  , object   , Item de .../pesos/pendentes
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJGrvPeso(oItem, aTotal, cSeqMae)

	Local cRota     := "/integracao/produtos/pesos/pendentes/"
	Local cIdPlat   := ""
	Local cAltEm    := ""
	Local cProd     := ""
	Local cOrigem   := ""
	Local cSeq      := ""
	Local cErro     := ""
	Local cRetorn   := ""
	Local cResp     := ""
	Local cErroHttp := ""
	Local nHttp     := 0
	Local nPeso     := 0
	Local lOk       := .F.
	Local aProd     := {}
	Local oBody     := Nil
	Local oErrExec  := Nil
	Local bErro     := Nil

	Private lMsErroAuto    := .F.
	Private lMsHelpAuto    := .T.
	Private lAutoErrNoFile := .T.

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oItem) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Peso de produto com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	cIdPlat := BJJsTxt(oItem, "id")                                                  // id na plataforma
	cAltEm  := BJJsTxt(oItem, "alteradoEm")                                          // versao lida
	cOrigem := BJJsTxt(oItem, "origem")                                              // "calculado" ou "digitado"
	cProd   := PadR(BJJsTxt(oItem, "produtoCodigo"), TamSX3("B1_COD")[1])            // produtoCodigo -> B1_COD
	nPeso   := Round(BJJsNum(oItem, "pesoBruto"), TamSX3("B1_PESBRU")[2])            // pesoBruto     -> B1_PESBRU

	If Empty(cIdPlat) .Or. Empty(cAltEm)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Peso de produto sem id ou sem versao. Ignorado.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	cSeq := U_BJENFILA("E", "produtos-pesos", cIdPlat, "GET", oItem:ToJson(), cSeqMae)

	If Empty(cSeq)
		cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
	EndIf

	If Empty(cErro) .And. nPeso <= 0
		cErro := "Peso bruto zerado na precisao do campo B1_PESBRU."
	EndIf

	If Empty(cErro)

		dbSelectArea("SB1")
		SB1->(dbSetOrder(1))   // B1_FILIAL + B1_COD

		If !SB1->(dbSeek(xFilial("SB1") + cProd))
			cErro := "Produto " + AllTrim(cProd) + " nao encontrado na SB1."
		EndIf

	EndIf

	// Gravacao e marcacao da mensagem andam juntas: se uma falha, a outra volta.
	// Nenhuma saida por Return/Exit de dentro da transacao.
	If Empty(cErro)

		Begin Transaction

			If SB1->B1_PESBRU == nPeso .Or. (SB1->B1_PESBRU > 0 .And. cOrigem != "digitado")

				// Ja esta como deve ficar: nada a gravar, so a confirmar
				lOk     := .T.
				cRetorn := "Produto " + AllTrim(cProd) + " ja tinha peso bruto " + cValToChar(SB1->B1_PESBRU) + "."

			Else

				aProd := {}
				aAdd(aProd, {"B1_COD"   , cProd, Nil})
				aAdd(aProd, {"B1_PESBRU", nPeso, Nil})

				bErro := ErrorBlock({|e| Break(e)})

				Begin Sequence

					lMsErroAuto := .F.
					MSExecAuto({|x, y| MATA010(x, y)}, aProd, 4)

					If lMsErroAuto
						cErro := "MATA010 recusou o peso: " + BJLogAuto()
					EndIf

				Recover Using oErrExec

					cErro := "Erro nao tratado ao gravar o peso pelo MATA010."
					If ValType(oErrExec) == "O"
						cErro += " " + AllTrim(oErrExec:Description)
					EndIf

				End Sequence

				ErrorBlock(bErro)

				// "Sem erro" nao prova gravacao (CRMA980, 14/12/2026): rele a SB1
				If Empty(cErro)
					dbSelectArea("SB1")
					SB1->(dbSetOrder(1))   // B1_FILIAL + B1_COD

					If SB1->(dbSeek(xFilial("SB1") + cProd)) .And. SB1->B1_PESBRU == nPeso
						lOk     := .T.
						cRetorn := "Produto " + AllTrim(cProd) + " com peso bruto " + cValToChar(nPeso) + " gravado."
					Else
						cErro := "MATA010 terminou sem erro, mas o B1_PESBRU nao ficou gravado."
					EndIf
				EndIf

			EndIf

			If lOk
				nPeso := SB1->B1_PESBRU   // o que vale no ERP volta na confirmacao

				If !U_BJGRAVA(cSeqMae, cSeq, "2", 0, cRetorn, xFilial("SB1") + "-" + AllTrim(cProd))
					lOk   := .F.
					cErro := "Peso gravado, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf
			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

	EndIf

	oBody := JsonObject():New()
	oBody["alteradoEm"] := cAltEm

	// Recusa: a mensagem fica com erro na SZZ e a plataforma mostra o motivo no
	// cadastro do produto. O item sai da fila la ate o peso mudar.
	If !Empty(cErro)

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Peso do produto " + AllTrim(cProd) + ": " + cErro, 0, 0, {})

		If !Empty(cSeq)
			U_BJGRAVA(cSeqMae, cSeq, "3", 0, cErro, "")
		EndIf

		oBody["mensagem"] := SubStr(cErro, 1, 2000)

		If !U_BJHTTP("PATCH", cRota + cIdPlat + "/erro", oBody:ToJson(), @cResp, @nHttp, @cErroHttp) .And. nHttp != 409
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao devolver o erro do peso " + cIdPlat + ;
				" (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		EndIf

		aTotal[4] += 1
		Return Nil

	EndIf

	// 409 = o peso mudou na tela depois da leitura: volta no proximo ciclo
	oBody["pesoBruto"] := nPeso

	If U_BJHTTP("PATCH", cRota + cIdPlat, oBody:ToJson(), @cResp, @nHttp, @cErroHttp)
		aTotal[2] += 1
	ElseIf nHttp == 409
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Peso " + cIdPlat + " mudou na plataforma depois da leitura. " + ;
			"Volta no proximo ciclo.", 0, 0, {})
		aTotal[3] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar o peso " + cIdPlat + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

// ===========================================================================
// NF-E DA CENTRAL DE NOTAS NO IMPORTADOR DE XML (SDS/SDT)
// ===========================================================================

/*/{Protheus.doc} BJLeDocs
Le na plataforma as NF-e e os CT-e mandados ao ERP pela Central de Notas (pela
tela ou pelo envio automatico) e grava cada um na SDS/SDT, com o arquivo XML
na pasta do importador (decisao
do usuario, 13/12/2026: comecar por SDS/SDT, para validar; a pre-nota nao e
gerada aqui).
A plataforma mantem o documento na fila ate a confirmacao ou o erro, entao o
GET e a fonte de cada ciclo. Documento cuja chave ja esta na SDS nao e
gravado de novo, so confirmado.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   aTotal , array    , [Referencia] Totalizadores
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJLeDocs(aTotal, cSeqMae)

	Local cRota  := "/integracao/documentos-recebidos/pendentes"
	Local cResp  := ""
	Local cErro  := ""
	Local nHttp  := 0
	Local nX     := 0
	Local oJson  := Nil
	Local aDados := {}

	// 20 por ciclo: cada documento traz os itens e ainda pede o XML a parte
	If !U_BJHTTP("GET", cRota + "?pageSize=20&page=1", "", @cResp, @nHttp, @cErro)

		If nHttp == 404
			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Rota " + cRota + " ainda nao existe na API. " + ;
				"Documentos recebidos ignorados neste ciclo.", 0, 0, {})
		Else
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao listar documentos recebidos pendentes: " + cErro, 0, 0, {})
			aTotal[4] += 1
		EndIf

		Return Nil

	EndIf

	oJson := JsonObject():New()

	If oJson:FromJson(cResp) != Nil
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Resposta invalida ao listar documentos recebidos pendentes.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	aDados := oJson:GetJsonObject("data")

	If ValType(aDados) != "A"
		aDados := {}
	EndIf

	For nX := 1 To Len(aDados)
		aTotal[1] += 1
		BJGrvSDS(aDados[nX], @aTotal, cSeqMae)
	Next nX

Return Nil

/*/{Protheus.doc} BJGrvSDS
Grava uma NF-e ou um CT-e da Central na SDS (cabecalho) e na SDT (itens), como a rotina
de importacao do ERP (modelo COMMI010, ReadXML). Fluxo:
1. valida o item e poe a mensagem na SZZ (REQ-001);
2. confere a filial (CNPJ do destinatario) e procura a chave na SDS;
3. acha o emitente na SA2 (na devolucao, na SA1) e o nosso produto na SA5
   (SA7), com a conversao de unidade;
4. grava o XML na pasta LIDO do importador;
5. SDS, SDT e marcacao da mensagem na mesma transacao (CON-001);
6. PATCH .../pendentes/{id} ou .../pendentes/{id}/erro, com o alteradoEm lido.
SDS/SDT nao tem rotina automatica: RecLock, como o modelo.
O CT-e (frete de venda) vem com um item so, de codigo FRETE: o nosso produto
de frete sai da amarracao SA5 da transportadora, que o importador grava na
primeira vez em que alguem escolhe o produto.
DS_STATUS como o modelo: "P" quando a SF1 ja existe, "E" com item sem
amarracao, em branco = apto a gerar a pre-nota.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   oDoc   , object   , Item de /integracao/documentos-recebidos/pendentes
@param   aTotal , array    , [Referencia] Totalizadores: [1] lidos [2] aplicados [3] ignorados [4] erros
@param   cSeqMae, character, ZY_CODIGO do lote (SZY) deste retorno
@return  Nil
/*/
Static Function BJGrvSDS(oDoc, aTotal, cSeqMae)

	Local cRota     := "/integracao/documentos-recebidos/pendentes/"
	Local cIdPlat   := ""
	Local cAltEm    := ""
	Local cChvAce   := ""
	Local cTipo     := ""
	Local cCgc      := ""
	Local cDest     := ""
	Local cDoc      := ""
	Local cSerie    := ""
	Local cCod      := ""
	Local cLoja     := ""
	Local cTransp   := ""
	Local cStatus   := ""
	Local cDocLog   := ""
	Local cArq      := ""
	Local cSeq      := ""
	Local cErro     := ""
	Local cMsg      := ""
	Local cResp     := ""
	Local cErroHttp := ""
	Local cEspeci   := "SPED"
	Local cXMod     := "1"
	Local dEmissa   := CToD("")
	Local nHttp     := 0
	Local nX        := 0
	Local nY        := 0
	Local nSemAmar  := 0
	Local lOk       := .F.
	Local lExiste   := .F.
	Local lCte      := .F.
	Local lStCte    := .F.
	Local aEmit     := {}
	Local aItens    := {}
	Local aVols     := {}
	Local aCab      := {}
	Local aSdt      := {}
	Local oBody     := Nil

	// Item de array lido de um JsonObject e "J", nao "O"
	If ValType(oDoc) != "J"
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Documento com formato invalido na resposta. Registro ignorado.", 0, 0, {})
		aTotal[4] += 1
		Return Nil
	EndIf

	cIdPlat := BJJsTxt(oDoc, "id")                                            // id na plataforma
	cAltEm  := BJJsTxt(oDoc, "alteradoEm")                                    // versao lida
	cChvAce := BJJsTxt(oDoc, "chave")                                         // DS_CHAVENF
	cTipo   := BJJsTxt(oDoc, "tipo")                                          // DS_TIPO: N normal, C complemento, D devolucao
	cCgc    := BJJsTxt(oDoc, "emitenteDocumento")                             // DS_CNPJ
	cDest   := BJJsTxt(oDoc, "destinatarioDocumento")                         // conferencia da filial
	dEmissa := SToD(StrTran(BJJsTxt(oDoc, "dtEmissao"), "-", ""))             // AAAA-MM-DD -> DS_EMISSA
	aItens  := oDoc:GetJsonObject("itens")
	lCte    := BJJsTxt(oDoc, "modelo") == "57"                                // CT-e de frete de venda

	If lCte
		cEspeci := "CTE"
		cXMod   := "2"
	EndIf

	If Empty(cIdPlat) .Or. Empty(cAltEm)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Documento sem id ou sem versao. Ignorado.", 0, 0, {})
		aTotal[3] += 1
		Return Nil
	EndIf

	cSeq := U_BJENFILA("E", "documentos-recebidos", cIdPlat, "GET", oDoc:ToJson(), cSeqMae)

	If Empty(cSeq)
		cErro := "Nao foi possivel gravar a mensagem na fila (SZZ)."
	ElseIf Len(cChvAce) != 44 .Or. Empty(cCgc) .Or. Empty(cTipo) .Or. Empty(dEmissa)
		cErro := "Documento sem chave de acesso, emitente, tipo ou data de emissao."
	ElseIf ValType(aItens) != "A" .Or. Len(aItens) == 0
		cErro := "Documento sem itens."
	ElseIf !(cDest == AllTrim(SM0->M0_CGC))
		// Gravar na filial errada so apareceria na apuracao do imposto
		cErro := "A nota e para o CNPJ " + cDest + ", e o retorno roda na filial " + cFilAnt + " (CNPJ " + AllTrim(SM0->M0_CGC) + ")."
	EndIf

	If Empty(cErro)

		dbSelectArea("SDS")
		dbSelectArea("SDT")

		cDoc   := StrZero(Val(BJJsTxt(oDoc, "numero")), TamSX3("F1_DOC")[1])  // numero -> DS_DOC com zeros a esquerda
		cSerie := PadR(BJJsTxt(oDoc, "serie"), TamSX3("F1_SERIE")[1])         // serie  -> DS_SERIE

		lExiste := BJTemSDS(cChvAce, "", "", "", "")

		If lExiste
			cMsg := "O documento ja estava no importador de XML (SDS); nada foi alterado."
			U_BJGRAVA(cSeqMae, cSeq, "2", 0, cMsg, cChvAce)
		EndIf

	EndIf

	If Empty(cErro) .And. !lExiste

		aEmit := BJEmitNF(cTipo, cCgc)

		If Len(aEmit) == 0
			If cTipo == "D"
				cErro := "Cliente com CNPJ/CPF " + cCgc + " nao encontrado (ou bloqueado) na SA1."
			Else
				cErro := "Fornecedor com CNPJ/CPF " + cCgc + " nao encontrado (ou bloqueado) na SA2."
			EndIf
		Else
			cCod  := aEmit[1]
			cLoja := aEmit[2]

			If BJTemSDS("", cDoc, cSerie, cCod, cLoja)
				cErro := "A SDS ja tem a nota " + cDoc + "/" + AllTrim(cSerie) + " do emitente " + cCod + "/" + cLoja + " com outra chave de acesso."
			EndIf
		EndIf

	EndIf

	If Empty(cErro) .And. !lExiste

		// Itens primeiro: o DS_STATUS depende de todos terem produto
		For nX := 1 To Len(aItens)
			aAdd(aSdt, BJItemSDT(aItens[nX], cTipo, cCgc, cCod, cLoja, cDoc, cSerie))
			If Empty(aSdt[nX][1][2])   // DT_COD e sempre o primeiro
				nSemAmar += 1
			EndIf
		Next nX

		dbSelectArea("SF1")
		SF1->(dbSetOrder(1))   // F1_FILIAL + F1_DOC + F1_SERIE + F1_FORNECE + F1_LOJA + F1_TIPO

		// No importador o CT-e tem situacoes proprias (COMXCTE e SDSLegenda):
		// 3 apto, 2 com ocorrencia, 1 gerado. So existem com a importacao de
		// CT-e ligada; sem ela a legenda nao as conhece e valem as da NF-e.
		If lCte .And. SDS->(FieldPos("DS_XMOD")) > 0 .And. GetMV("MV_CMXML28", .T.)
			lStCte := GetMV("MV_CMXML28") == "S"
		EndIf

		If lStCte
			cStatus := "3"
		EndIf

		If SF1->(dbSeek(xFilial("SF1") + cDoc + cSerie + cCod + cLoja))
			If lStCte
				cStatus := "1"
			Else
				cStatus := "P"
			EndIf
		ElseIf nSemAmar > 0
			If lStCte
				cStatus := "2"
			Else
				cStatus := "E"
			EndIf
			cDocLog := "Nota Fiscal com itens sem amarracao Produto x Fornecedor"
		EndIf

		// Transportadora e opcional: sem cadastro na SA4 fica em branco
		If !Empty(BJJsTxt(oDoc, "transportadorDocumento"))
			dbSelectArea("SA4")
			SA4->(dbSetOrder(3))   // A4_FILIAL + A4_CGC
			If SA4->(dbSeek(xFilial("SA4") + PadR(BJJsTxt(oDoc, "transportadorDocumento"), TamSX3("A4_CGC")[1])))
				cTransp := SA4->A4_COD
			EndIf
		EndIf

		// Mapeamento do documento da fila -> SDS
		aAdd(aCab, {"DS_FILIAL"  , xFilial("SDS")})
		aAdd(aCab, {"DS_CNPJ"    , cCgc})                                     // emitenteDocumento -> DS_CNPJ
		aAdd(aCab, {"DS_DOC"     , cDoc})                                     // numero -> DS_DOC
		aAdd(aCab, {"DS_SERIE"   , cSerie})                                   // serie -> DS_SERIE
		aAdd(aCab, {"DS_FORNEC"  , cCod})                                     // SA2 (SA1 na devolucao)
		aAdd(aCab, {"DS_LOJA"    , cLoja})
		aAdd(aCab, {"DS_EMISSA"  , dEmissa})                                  // dtEmissao -> DS_EMISSA
		aAdd(aCab, {"DS_EST"     , BJJsTxt(oDoc, "emitenteUf")})              // emitenteUf -> DS_EST
		aAdd(aCab, {"DS_TIPO"    , cTipo})                                    // tipo -> DS_TIPO
		aAdd(aCab, {"DS_FORMUL"  , "N"})                                      // formulario proprio: nao
		aAdd(aCab, {"DS_DTDIGI"  , dDataBase})
		aAdd(aCab, {"DS_ESPECI"  , cEspeci})                                  // modelo: 55 SPED, 57 CTE
		aAdd(aCab, {"DS_ARQUIVO" , cChvAce + ".xml"})                         // o BJArqSDS (BJPLA003) acha por este nome
		aAdd(aCab, {"DS_STATUS"  , cStatus})
		aAdd(aCab, {"DS_DOCLOG"  , cDocLog})
		aAdd(aCab, {"DS_CHAVENF" , cChvAce})                                  // chave -> DS_CHAVENF
		aAdd(aCab, {"DS_VERSAO"  , BJJsTxt(oDoc, "versao")})                  // versao -> DS_VERSAO
		aAdd(aCab, {"DS_USERIMP" , "PLATAFORMA"})                             // quem importou
		aAdd(aCab, {"DS_DATAIMP" , dDataBase})
		aAdd(aCab, {"DS_HORAIMP" , SubStr(Time(), 1, 5)})
		aAdd(aCab, {"DS_FRETE"   , BJJsNum(oDoc, "valorFrete")})              // valorFrete -> DS_FRETE
		aAdd(aCab, {"DS_SEGURO"  , BJJsNum(oDoc, "valorSeguro")})             // valorSeguro -> DS_SEGURO
		aAdd(aCab, {"DS_DESPESA" , BJJsNum(oDoc, "valorDespesa")})            // valorDespesa -> DS_DESPESA
		aAdd(aCab, {"DS_DESCONTO", BJJsNum(oDoc, "valorDesconto")})           // valorDesconto -> DS_DESCONTO
		aAdd(aCab, {"DS_VALMERC" , BJJsNum(oDoc, "valorProdutos")})           // valorProdutos -> DS_VALMERC
		aAdd(aCab, {"DS_TPFRETE" , BJJsTxt(oDoc, "tipoFrete")})               // tipoFrete (C, F, T, R, D, S) -> DS_TPFRETE
		aAdd(aCab, {"DS_TRANSP"  , cTransp})                                  // transportadorDocumento -> SA4
		aAdd(aCab, {"DS_PLACA"   , BJJsTxt(oDoc, "placa")})                   // placa -> DS_PLACA
		aAdd(aCab, {"DS_PLIQUI"  , BJJsNum(oDoc, "pesoLiquido")})             // pesoLiquido -> DS_PLIQUI
		aAdd(aCab, {"DS_PBRUTO"  , BJJsNum(oDoc, "pesoBruto")})               // pesoBruto -> DS_PBRUTO

		aVols := oDoc:GetJsonObject("volumes")

		If ValType(aVols) == "A"
			For nX := 1 To Min(Len(aVols), 4)                                 // a SDS tem quatro pares
				aAdd(aCab, {"DS_ESPECI" + cValToChar(nX), BJJsTxt(aVols[nX], "especie")})
				aAdd(aCab, {"DS_VOLUME" + cValToChar(nX), BJJsNum(aVols[nX], "quantidade")})
			Next nX
		EndIf

		// Campos do importador do cliente: so entram se existirem (abaixo)
		aAdd(aCab, {"DS_XNAT"   , BJJsTxt(oDoc, "naturezaOperacao")})         // naturezaOperacao -> DS_XNAT
		aAdd(aCab, {"DS_XNOME"  , BJJsTxt(oDoc, "emitenteNome")})             // emitenteNome -> DS_XNOME
		aAdd(aCab, {"DS_XFANT"  , BJJsTxt(oDoc, "emitenteFantasia")})         // emitenteFantasia -> DS_XFANT
		aAdd(aCab, {"DS_XMOD"   , cXMod})                                     // modelo: 55 -> 1 NF-e, 57 -> 2 CT-e
		aAdd(aCab, {"DS_XOBSNF" , BJJsTxt(oDoc, "observacao")})               // observacao -> DS_XOBSNF

		// O arquivo vai antes da transacao: se ele falhar nada e gravado, e
		// arquivo sem registro (transacao desfeita) e aproveitado no reenvio.
		cArq := BJPastaNF(dEmissa, lCte) + cChvAce + ".xml"

		If !File(cArq)
			cErro := BJBaixaNF(cIdPlat, cArq)
		EndIf

	EndIf

	// Gravacao e marcacao da mensagem andam juntas: se uma falha, a outra
	// volta. Nenhuma saida por Return/Exit de dentro da transacao.
	If Empty(cErro) .And. !lExiste

		Begin Transaction

			lOk := RecLock("SDS", .T.)

			If lOk
				For nX := 1 To Len(aCab)
					If SDS->(FieldPos(aCab[nX][1])) > 0
						SDS->(FieldPut(FieldPos(aCab[nX][1]), aCab[nX][2]))
					EndIf
				Next nX
				SDS->(MsUnlock())
			Else
				cErro := "Nao foi possivel incluir o cabecalho na SDS."
			EndIf

			For nX := 1 To Len(aSdt)
				If lOk
					lOk := RecLock("SDT", .T.)
					If lOk
						For nY := 1 To Len(aSdt[nX])
							If SDT->(FieldPos(aSdt[nX][nY][1])) > 0
								SDT->(FieldPut(FieldPos(aSdt[nX][nY][1]), aSdt[nX][nY][2]))
							EndIf
						Next nY
						SDT->(MsUnlock())
					Else
						cErro := "Nao foi possivel incluir o item " + cValToChar(nX) + " na SDT."
					EndIf
				EndIf
			Next nX

			If lOk
				cMsg := "Gravado no importador de XML (SDS/SDT) com " + cValToChar(Len(aSdt)) + " item(ns)."

				If cStatus == "P" .Or. cStatus == "1"
					cMsg += " A nota ja estava lancada no ERP."
				ElseIf nSemAmar > 0
					cMsg += " " + cValToChar(nSemAmar) + " sem amarracao com o nosso produto."
				EndIf

				If !U_BJGRAVA(cSeqMae, cSeq, "2", 0, cMsg, cChvAce)
					lOk   := .F.
					cErro := "Documento gravado, mas a mensagem " + cSeq + " nao pode ser marcada."
				EndIf
			EndIf

			If !lOk
				DisarmTransaction()
			EndIf

		End Transaction

	EndIf

	oBody := JsonObject():New()
	oBody["alteradoEm"] := cAltEm

	// Recusa: a mensagem fica com erro na SZZ e a Central mostra o motivo no
	// documento, com o botao de reenviar.
	If !Empty(cErro)

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Documento recebido " + cChvAce + ": " + cErro, 0, 0, {})

		If !Empty(cSeq)
			U_BJGRAVA(cSeqMae, cSeq, "3", 0, cErro, "")
		EndIf

		oBody["mensagem"] := SubStr(cErro, 1, 2000)

		If !U_BJHTTP("PATCH", cRota + cIdPlat + "/erro", oBody:ToJson(), @cResp, @nHttp, @cErroHttp) .And. nHttp != 409
			FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao devolver o erro do documento " + cChvAce + ;
				" (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		EndIf

		aTotal[4] += 1
		Return Nil

	EndIf

	// 409 = reenviado na tela depois da leitura: volta no proximo ciclo e cai
	// no "ja estava na SDS" acima, sem duplicar.
	oBody["mensagem"] := cMsg

	If U_BJHTTP("PATCH", cRota + cIdPlat, oBody:ToJson(), @cResp, @nHttp, @cErroHttp)
		aTotal[2] += 1
	ElseIf nHttp == 409
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Documento " + cChvAce + " foi reenviado depois da leitura. " + ;
			"Volta no proximo ciclo.", 0, 0, {})
		aTotal[3] += 1
	Else
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Falha ao confirmar o documento " + cChvAce + ;
			" na plataforma (HTTP " + cValToChar(nHttp) + "): " + cErroHttp, 0, 0, {})
		aTotal[4] += 1
	EndIf

Return Nil

/*/{Protheus.doc} BJItemSDT
Monta um item da SDT a partir do item da fila: nosso produto pela amarracao,
quantidade e preco na 1a unidade e pedido de compra citado no XML.
Com A5_UMNFE (A7_UMNFE) = "2" o fornecedor fatura na nossa 2a unidade: a
quantidade e convertida pelo fator do produto e o preco acompanha, como no
modelo COMMI010. Diferenca para o modelo: la a DT_QTSEGUM recebe sempre a
quantidade do XML; aqui, quando a nota vem na 1a unidade, ela e convertida.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   oItem , object   , Item do documento da fila
@param   cTipo , character, N, C ou D
@param   cCgc  , character, CNPJ/CPF do emitente
@param   cCod  , character, Codigo do emitente
@param   cLoja , character, Loja do emitente
@param   cDoc  , character, Numero da nota
@param   cSerie, character, Serie da nota
@return  array, {{campo, valor}, ...} com DT_COD na primeira posicao
/*/
Static Function BJItemSDT(oItem, cTipo, cCgc, cCod, cLoja, cDoc, cSerie)

	Local aRet    := {}
	Local aAmar   := BJPrdNF(cTipo, cCod, cLoja, BJJsTxt(oItem, "codigo"))
	Local cProd   := aAmar[1]
	Local cPed    := BJJsTxt(oItem, "pedidoNumero")
	Local cItPed  := BJJsTxt(oItem, "pedidoItem")
	Local cCfRet  := "N"
	Local cNcm    := ""
	Local cUm     := ""
	Local cSegUm  := ""
	Local nQtdXml := BJJsNum(oItem, "quantidade")
	Local nQuant  := nQtdXml
	Local nQtSeg  := 0
	Local nUnit   := BJJsNum(oItem, "valorUnitario")
	Local nTamPed := TamSX3("DT_PEDIDO")[1]
	Local nTamIt  := TamSX3("DT_ITEMPC")[1]

	If !Empty(cProd)

		dbSelectArea("SB1")
		SB1->(dbSetOrder(1))   // B1_FILIAL + B1_COD

		If SB1->(dbSeek(xFilial("SB1") + cProd))

			cUm    := SB1->B1_UM
			cSegUm := SB1->B1_SEGUM
			cNcm   := SB1->B1_POSIPI

			If aAmar[2] == "2" .And. SB1->B1_CONV > 0
				nQtSeg := nQtdXml
				nQuant := ConvUM(cProd, nQtdXml, nQtdXml, 1)
				If SB1->B1_TIPCONV == "M"
					nUnit := nUnit * SB1->B1_CONV
				Else
					nUnit := nUnit / SB1->B1_CONV
				EndIf
			ElseIf !Empty(cSegUm)
				nQtSeg := ConvUM(cProd, nQtdXml, 0, 2)
			EndIf

		EndIf

	EndIf

	// Pedido citado pelo fornecedor: so vale se for dele, deste produto e
	// ainda tiver saldo. Senao fica em branco, para escolher no importador.
	If !Empty(cPed) .And. !Empty(cItPed) .And. !Empty(cProd)

		cPed   := PadR(Right(cPed, nTamPed), nTamPed)
		cItPed := PadL(Right(cItPed, nTamIt), nTamIt, "0")

		dbSelectArea("SC7")
		SC7->(dbSetOrder(1))   // C7_FILIAL + C7_NUM + C7_ITEM + C7_SEQUEN

		If !SC7->(dbSeek(xFilial("SC7") + cPed + cItPed)) .Or. ;
			!(SC7->C7_FORNECE == cCod .And. SC7->C7_LOJA == cLoja .And. SC7->C7_PRODUTO == cProd) .Or. ;
			(SC7->C7_QUANT - SC7->C7_QUJE - SC7->C7_QTDACLA) <= 0 .Or. ;
			SC7->C7_ENCER == "E" .Or. SC7->C7_RESIDUO == "S"
			cPed   := ""
			cItPed := ""
		EndIf

	Else
		cPed   := ""
		cItPed := ""
	EndIf

	// DT_CFOP no importador nao guarda o CFOP: "S" quando ele esta na lista
	// de retorno de beneficiamento (MV_CMXML19), "N" nos demais.
	If GetMV("MV_CMXML19", .T.) .And. !Empty(BJJsTxt(oItem, "cfop"))
		If BJJsTxt(oItem, "cfop") $ GetMV("MV_CMXML19")
			cCfRet := "S"
		EndIf
	EndIf

	aAdd(aRet, {"DT_COD"    , cProd})                                         // amarracao SA5/SA7 -> DT_COD (primeiro, ver BJGrvSDS)
	aAdd(aRet, {"DT_FILIAL" , xFilial("SDT")})
	aAdd(aRet, {"DT_CNPJ"   , cCgc})
	aAdd(aRet, {"DT_FORNEC" , cCod})
	aAdd(aRet, {"DT_LOJA"   , cLoja})
	aAdd(aRet, {"DT_DOC"    , cDoc})
	aAdd(aRet, {"DT_SERIE"  , cSerie})
	aAdd(aRet, {"DT_ITEM"   , StrZero(BJJsNum(oItem, "numeroItem"), TamSX3("D1_ITEM")[1])}) // numeroItem -> DT_ITEM
	aAdd(aRet, {"DT_PRODFOR", BJJsTxt(oItem, "codigo")})                      // codigo -> DT_PRODFOR
	aAdd(aRet, {"DT_DESCFOR", BJJsTxt(oItem, "descricao")})                   // descricao -> DT_DESCFOR
	aAdd(aRet, {"DT_QUANT"  , nQuant})                                        // quantidade na 1a unidade
	aAdd(aRet, {"DT_VUNIT"  , Round(nUnit, TamSX3("DT_VUNIT")[2])})           // preco na 1a unidade
	aAdd(aRet, {"DT_TOTAL"  , BJJsNum(oItem, "valorTotal")})                  // valorTotal -> DT_TOTAL
	aAdd(aRet, {"DT_VALFRE" , BJJsNum(oItem, "valorFrete")})                  // valorFrete -> DT_VALFRE
	aAdd(aRet, {"DT_SEGURO" , BJJsNum(oItem, "valorSeguro")})                 // valorSeguro -> DT_SEGURO
	aAdd(aRet, {"DT_DESPESA", BJJsNum(oItem, "valorDespesa")})                // valorDespesa -> DT_DESPESA
	aAdd(aRet, {"DT_VALDESC", BJJsNum(oItem, "valorDesconto")})               // valorDesconto -> DT_VALDESC
	aAdd(aRet, {"DT_PEDIDO" , cPed})                                          // pedidoNumero conferido na SC7
	aAdd(aRet, {"DT_ITEMPC" , cItPed})                                        // pedidoItem conferido na SC7
	aAdd(aRet, {"DT_CFOP"   , cCfRet})
	aAdd(aRet, {"DT_POSIPI" , cNcm})                                          // NCM do nosso cadastro
	aAdd(aRet, {"DT_UM"     , cUm})                                           // B1_UM

	If !Empty(cSegUm)
		aAdd(aRet, {"DT_SEGUM"  , cSegUm})                                    // B1_SEGUM
		aAdd(aRet, {"DT_QTSEGUM", nQtSeg})
	EndIf

	// Campos do importador do cliente, com o valor como veio no XML
	aAdd(aRet, {"DT_XPOSIPI", BJJsTxt(oItem, "ncm")})                         // ncm -> DT_XPOSIPI
	aAdd(aRet, {"DT_XCFOP"  , BJJsTxt(oItem, "cfop")})                        // cfop -> DT_XCFOP
	aAdd(aRet, {"DT_XQUANT" , nQtdXml})                                       // quantidade -> DT_XQUANT
	aAdd(aRet, {"DT_XUM"    , BJJsTxt(oItem, "unidade")})                     // unidade -> DT_XUM

Return aRet

/*/{Protheus.doc} BJEmitNF
Acha o emitente da nota pelo CNPJ/CPF: fornecedor (SA2) na compra e no
complemento, cliente (SA1) na devolucao. Bloqueado nao conta. Com mais de um
cadastro ativo no mesmo CNPJ vale o primeiro - o modelo pergunta na tela, e
aqui nao ha tela.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   cTipo, character, N, C ou D
@param   cCgc , character, CNPJ/CPF, so digitos
@return  array, {codigo, loja}, ou vazio quando nao achou
/*/
Static Function BJEmitNF(cTipo, cCgc)

	Local aRet := {}

	If cTipo == "D"

		dbSelectArea("SA1")
		SA1->(dbSetOrder(3))   // A1_FILIAL + A1_CGC
		SA1->(dbSeek(xFilial("SA1") + PadR(cCgc, TamSX3("A1_CGC")[1])))

		While Len(aRet) == 0 .And. SA1->(!Eof()) .And. SA1->A1_FILIAL == xFilial("SA1") .And. AllTrim(SA1->A1_CGC) == cCgc
			If SA1->A1_MSBLQL != "1"
				aRet := {SA1->A1_COD, SA1->A1_LOJA}
			EndIf
			SA1->(dbSkip())
		End

	Else

		dbSelectArea("SA2")
		SA2->(dbSetOrder(3))   // A2_FILIAL + A2_CGC
		SA2->(dbSeek(xFilial("SA2") + PadR(cCgc, TamSX3("A2_CGC")[1])))

		While Len(aRet) == 0 .And. SA2->(!Eof()) .And. SA2->A2_FILIAL == xFilial("SA2") .And. AllTrim(SA2->A2_CGC) == cCgc
			If SA2->A2_MSBLQL != "1"
				aRet := {SA2->A2_COD, SA2->A2_LOJA}
			EndIf
			SA2->(dbSkip())
		End

	EndIf

Return aRet

/*/{Protheus.doc} BJPrdNF
Nosso produto pelo codigo do parceiro, como o U_BUSCSB1 do modelo COMXI010:
SA5 (fornecedor) na nota normal, SA7 (cliente) na devolucao, e so produto nao
bloqueado. Na nota de complemento o modelo procura na SA7 com o codigo do
fornecedor e nunca acha; aqui ela usa a SA5.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   cTipo  , character, N, C ou D
@param   cCod   , character, Codigo do emitente
@param   cLoja  , character, Loja do emitente
@param   cCodPar, character, Codigo do produto no parceiro
@return  array, {B1_COD, unidade da nota ("1", "2" ou vazio)}; B1_COD vazio sem amarracao
/*/
Static Function BJPrdNF(cTipo, cCod, cLoja, cCodPar)

	Local aRet   := {Space(TamSX3("B1_COD")[1]), ""}
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	If Empty(cCodPar)
		Return aRet
	EndIf

	If cTipo == "D"

		dbSelectArea("SA7")

		cQuery := "SELECT SB1.B1_COD PRODUTO"
		If SA7->(FieldPos("A7_UMNFE")) > 0
			cQuery += ", SA7.A7_UMNFE UMNFE "
		Else
			cQuery += ", ' ' UMNFE "
		EndIf
		cQuery += "  FROM " + RetSqlName("SA7") + " SA7 "
		cQuery += " INNER JOIN " + RetSqlName("SB1") + " SB1 "
		cQuery += "    ON SB1.D_E_L_E_T_ = ' ' AND SB1.B1_FILIAL = ? "
		cQuery += "   AND SB1.B1_COD = SA7.A7_PRODUTO AND SB1.B1_MSBLQL <> '1' "
		cQuery += " WHERE SA7.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SA7.A7_FILIAL  = ? "
		cQuery += "   AND SA7.A7_CLIENTE = ? "
		cQuery += "   AND SA7.A7_LOJA    = ? "
		cQuery += "   AND SA7.A7_CODCLI  = ? "
		cQuery += " ORDER BY SA7.R_E_C_N_O_ "

		oStmt := FWExecStatement():New(ChangeQuery(cQuery))
		oStmt:SetString(1, xFilial("SB1"))
		oStmt:SetString(2, xFilial("SA7"))
		oStmt:SetString(3, cCod)
		oStmt:SetString(4, cLoja)
		oStmt:SetString(5, PadR(cCodPar, TamSX3("A7_CODCLI")[1]))

	Else

		dbSelectArea("SA5")

		cQuery := "SELECT SB1.B1_COD PRODUTO"
		If SA5->(FieldPos("A5_UMNFE")) > 0
			cQuery += ", SA5.A5_UMNFE UMNFE "
		Else
			cQuery += ", ' ' UMNFE "
		EndIf
		cQuery += "  FROM " + RetSqlName("SA5") + " SA5 "
		cQuery += " INNER JOIN " + RetSqlName("SB1") + " SB1 "
		cQuery += "    ON SB1.D_E_L_E_T_ = ' ' AND SB1.B1_FILIAL = ? "
		cQuery += "   AND SB1.B1_COD = SA5.A5_PRODUTO AND SB1.B1_MSBLQL <> '1' "
		cQuery += " WHERE SA5.D_E_L_E_T_ = ' ' "
		cQuery += "   AND SA5.A5_FILIAL  = ? "
		cQuery += "   AND SA5.A5_FORNECE = ? "
		cQuery += "   AND SA5.A5_LOJA    = ? "
		cQuery += "   AND SA5.A5_CODPRF  = ? "
		cQuery += " ORDER BY SA5.R_E_C_N_O_ "

		oStmt := FWExecStatement():New(ChangeQuery(cQuery))
		oStmt:SetString(1, xFilial("SB1"))
		oStmt:SetString(2, xFilial("SA5"))
		oStmt:SetString(3, cCod)
		oStmt:SetString(4, cLoja)
		oStmt:SetString(5, PadR(cCodPar, TamSX3("A5_CODPRF")[1]))

	EndIf

	cAlias := oStmt:OpenAlias()

	If (cAlias)->(!Eof())
		aRet := {(cAlias)->PRODUTO, AllTrim((cAlias)->UMNFE)}
	EndIf

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return aRet

/*/{Protheus.doc} BJTemSDS
Diz se a SDS da filial ja tem o documento: pela chave de acesso ou, sem ela,
por numero, serie e emitente (a chave da tabela).
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   cChvAce, character, Chave de acesso; vazia = procura pelos demais
@param   cDoc   , character, DS_DOC
@param   cSerie , character, DS_SERIE
@param   cCod   , character, DS_FORNEC
@param   cLoja  , character, DS_LOJA
@return  logical, .T. quando ja existe
/*/
Static Function BJTemSDS(cChvAce, cDoc, cSerie, cCod, cLoja)

	Local lRet   := .F.
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil

	cQuery := "SELECT SDS.R_E_C_N_O_ REC "
	cQuery += "  FROM " + RetSqlName("SDS") + " SDS "
	cQuery += " WHERE SDS.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SDS.DS_FILIAL  = ? "

	If !Empty(cChvAce)
		cQuery += "   AND SDS.DS_CHAVENF = ? "
	Else
		cQuery += "   AND SDS.DS_DOC     = ? "
		cQuery += "   AND SDS.DS_SERIE   = ? "
		cQuery += "   AND SDS.DS_FORNEC  = ? "
		cQuery += "   AND SDS.DS_LOJA    = ? "
	EndIf

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SDS"))

	If !Empty(cChvAce)
		oStmt:SetString(2, PadR(cChvAce, TamSX3("DS_CHAVENF")[1]))
	Else
		oStmt:SetString(2, PadR(cDoc, TamSX3("DS_DOC")[1]))
		oStmt:SetString(3, PadR(cSerie, TamSX3("DS_SERIE")[1]))
		oStmt:SetString(4, cCod)
		oStmt:SetString(5, cLoja)
	EndIf

	cAlias := oStmt:OpenAlias()
	lRet   := (cAlias)->(!Eof())

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

Return lRet

/*/{Protheus.doc} BJPastaNF
Pasta do importador para o documento ja lido, criada se faltar:
<StartPath>\NFE (ou CTE)\<CNPJ da filial>\ENTRADA\LIDO\<ano>\<mes>\, pela emissao e com
o mes sem zero a esquerda - a mesma que o BJArqSDS (BJPLA003) procura.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   dEmissa, date   , Data de emissao
@param   lCte   , logical, .T. = pasta do CT-e (CTE no lugar de NFE)
@return  character, Caminho com a barra no fim
/*/
Static Function BJPastaNF(dEmissa, lCte)

	Local cPasta  := AllTrim(GetPvProfString(GetEnvServer(), "StartPath", "", GetADV97()))
	Local aNiveis := {"NFE", AllTrim(SM0->M0_CGC), "ENTRADA", "LIDO", cValToChar(Year(dEmissa)), cValToChar(Month(dEmissa))}
	Local nX      := 0

	If lCte
		aNiveis[1] := "CTE"
	EndIf

	// MakeDir cria um nivel por vez; o que ja existe so devolve erro, sem efeito
	For nX := 1 To Len(aNiveis)
		cPasta += aNiveis[nX] + "\"
		MakeDir(cPasta)
	Next nX

Return cPasta

/*/{Protheus.doc} BJBaixaNF
Busca na plataforma o XML de um documento da fila e grava no servidor, byte a
byte como a plataforma guardou. Arquivo incompleto e apagado: ficaria valendo
como bom no proximo ciclo.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   cIdPlat, character, id do documento na fila
@param   cArq   , character, Caminho de destino no servidor
@return  character, Vazio quando gravou; senao o motivo
/*/
Static Function BJBaixaNF(cIdPlat, cArq)

	Local cRet  := ""
	Local cResp := ""
	Local cXml  := ""
	Local nHttp := 0
	Local nHdl  := -1
	Local nGrv  := 0
	Local oJson := Nil

	If !U_BJHTTP("GET", "/integracao/documentos-recebidos/pendentes/" + cIdPlat + "/xml", "", @cResp, @nHttp, @cRet)
		Return "Nao foi possivel baixar o XML (HTTP " + cValToChar(nHttp) + "): " + cRet
	EndIf

	cRet  := ""
	oJson := JsonObject():New()

	If oJson:FromJson(cResp) == Nil
		cXml := Decode64(BJJsTxt(oJson, "xmlBase64"))
	EndIf

	If Empty(cXml)
		cRet := "A plataforma nao devolveu o XML do documento."
	Else
		nHdl := FCreate(cArq)

		If nHdl < 0
			cRet := "Nao foi possivel criar o arquivo " + cArq + " (FError " + cValToChar(FError()) + ")."
		Else
			nGrv := FWrite(nHdl, cXml)
			FClose(nHdl)

			If nGrv != Len(cXml)
				FErase(cArq)
				cRet := "Gravacao incompleta do arquivo " + cArq + "."
			EndIf
		EndIf
	EndIf

Return cRet

/*/{Protheus.doc} BJJsNum
Valor numerico de uma propriedade do JSON; null, ausente ou de outro tipo
vira zero.
@type    Static Function
@author  Ricardo P Sotomayor
@since   13/12/2026
@param   oJson, object   , Objeto lido da API
@param   cNome, character, Nome da propriedade
@return  numeric, Valor, ou zero
/*/
Static Function BJJsNum(oJson, cNome)

	Local nRet   := 0
	Local xValor := oJson:GetJsonObject(cNome)

	If ValType(xValor) == "N"
		nRet := xValor
	EndIf

Return nRet

// ===========================================================================
// DRENAGEM
// ===========================================================================

/*/{Protheus.doc} BJDRENA
Envia as mensagens de saida da fila, pela prioridade dos lotes.
A cada volta pega o lote aberto de maior peso (ZY_PRIOR) que ainda tem
mensagem de saida pendente, le no maximo MV_BJAPI12 mensagens dele (a fatia),
envia e volta a perguntar: se chegou lote mais pesado nesse meio tempo, e ele
que sai agora. Uma carga grande nunca segura o dia a dia por mais de uma fatia.
Erro de DADO (400, 404, 409, 422) marca aquela mensagem e o envio segue; erro
de API ou rede (transporte, 5xx, 401, 403, 429) para a chamada - insistir so
acumularia falha.
Mensagem cuja chave ja tem versao mais nova em lote posterior e marcada
executada sem envio: a carga, que sai depois, nao sobrescreve na plataforma o
que o dia a dia ja mandou.
Ver docs/planos/2026-09-26-filas-prioridade-integracao.md.
@type    User Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   nLimite , numeric  , Maximo de mensagens lidas nesta chamada. Zero, sem limite
@param   cSeqMae , character, ZY_CODIGO de um lote so (Enviar do monitor). Vazio segue a prioridade
@param   oProcess, object   , MsNewProcess do monitor, para as reguas. Nil no agendamento
@return  array, {nLidas, nEnviadas, nErros}
@example aTot := U_BJDRENA(0)
/*/
User Function BJDRENA(nLimite, cSeqMae, oProcess)

	Local aTotal  := {0, 0, 0}
	Local aGrupos := {}
	Local nGrupo  := 0
	Local nNoGrp  := 0
	Local nPasso  := 0
	Local nPassos := 0
	Local aFila   := {}
	Local aCat    := U_BJCATALO()
	Local aEnt    := {}
	Local aFeitos := {}
	Local cLote   := ""
	Local cStatus := ""
	Local cRota   := ""
	Local cResp   := ""
	Local cErro   := ""
	Local cNovo   := ""
	Local cQuery  := ""
	Local cAlias  := ""
	Local oStmt   := Nil
	Local nHttp   := 0
	Local nPos    := 0
	Local nPosCat := 0
	Local nPrior  := 0
	Local nFatia  := 0
	Local nCabe   := 0
	Local nSuper  := 0
	Local lFatiou := .F.
	Local lParou  := .F.
	Local nFase   := 1
	Local cStFase := ""
	Local cRotulo := ""
	Local aStatus := {}
	Local nX      := 0

	Local nPausa   := 0
	Local cTrava   := ""
	Local cInicio  := ""
	Local nSeg     := Seconds()

	// Agendamento tipo Job: o WFLAUNCHER passa {empresa, filial} no PRIMEIRO
	// parametro, e o nLimite chegava como array - o Default nao age (so troca
	// Nil) e o "nLimite > 0" caia em "type mismatch on compare". Aproveita a
	// empresa/filial para o ambiente e volta o parametro ao padrao.
	If ValType(nLimite) == "A"
		U_BJAMBIENTE(nLimite[1], nLimite[2])
		nLimite := 0
	EndIf

	Default nLimite := 0
	Default cSeqMae := ""

	// Primeira linha de toda rotina agendavel. Agendamento cadastrado como Job
	// e lancado pelo agente do Schedule via WFLAUNCHER, SEM ambiente: cFilAnt
	// nem existe, e a proxima leitura de parametro cai em "CFILANT".
	U_BJAMBIENTE()

	// Parametros lidos aqui, uma vez: dentro dos lacos seria uma leitura por
	// mensagem enviada. **Depois** do ambiente, e nao na declaracao do Local -
	// Local e avaliado antes da primeira instrucao, logo antes do U_BJAMBIENTE.
	nPausa := GetMV("MV_BJAPI08")   // ms entre requisicoes
	nFatia := GetMV("MV_BJAPI12")   // mensagens por fatia, entre uma conferencia de prioridade e outra

	If nFatia <= 0
		nFatia := 2000
	EndIf

	If !AllTrim(Upper(GetMV("MV_BJAPI03"))) == "S"
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Integracao BJ desabilitada (MV_BJAPI03). Fila nao drenada.", 0, 0, {})
		Return aTotal
	EndIf

	// Um envio por vez, venha do agendamento ou do monitor: os dois chamam esta
	// funcao. A trava e por nome (LockByName): o servidor a solta quando a thread termina,
	// mesmo que caia com erro - nao sobra trava para apagar a mao.
	cTrava := "BJPLA_ENVIO"

	If !LockByName(cTrava, .T., .F.)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Envio ja em andamento. Chamada ignorada.", 0, 0, {})
		ConOut("[BJPLA] U_BJDRENA ignorado - ja ha um envio em andamento (trava BJPLA_ENVIO); ele pega os lotes liberados na proxima volta")
		Return aTotal
	EndIf

	// Batimento: quem segura a trava e ate onde chegou, para o monitor saber se
	// o envio esta lento ou parado. Atualizado na leitura e no envio; apagado
	// antes de cada UnLockByName.
	cInicio := DtoS(Date()) + " " + Time()
	U_BJBATIDA(cInicio, "procurando lotes em aberto")

	ConOut("[BJPLA] U_BJDRENA inicio - thread " + cValToChar(ThreadId()) + " - fatia " + cValToChar(nFatia) + ;
		Iif(Empty(cSeqMae), "", " - so o lote " + AllTrim(cSeqMae)))

	While !lParou

		If nLimite > 0 .And. aTotal[1] >= nLimite
			Exit
		EndIf

		// ---------------------------------------------------------------
		// Qual lote agora. O Enviar do monitor manda um lote so; o resto segue
		// a prioridade: o de maior peso que ainda tem saida pendente, e entre
		// os de mesmo peso o mais antigo. aFeitos sao os lotes que esta chamada
		// ja leu ate o fim - o que sobrou neles e erro desta volta, e tentar de
		// novo agora so repetiria o erro.
		// ---------------------------------------------------------------
		If !Empty(cSeqMae)

			If aScan(aFeitos, {|c| c == AllTrim(cSeqMae)}) > 0
				Exit
			EndIf

			cLote  := AllTrim(cSeqMae)
			nPrior := 0

		Else

			cQuery := "SELECT SZY.ZY_CODIGO, SZY.ZY_PRIOR "
			cQuery += "  FROM " + RetSqlName("SZY") + " SZY "
			cQuery += " WHERE SZY.D_E_L_E_T_ = ' ' "
			cQuery += "   AND SZY.ZY_FILIAL  = ? "
			cQuery += "   AND SZY.ZY_STATUS IN ('1', '3') "
			// So lote LIBERADO: a coleta preenche o fim ao fechar o lote. O que
			// ainda esta sendo gerado tem o fim vazio e nao e tocado - senao o
			// envio pegaria o lote pela metade, e o fecharia com a coleta ainda
			// gravando nele.
			cQuery += "   AND SZY.ZY_DTFIM   > ' ' "
			cQuery += "   AND EXISTS (SELECT 1 "
			cQuery += "                 FROM " + RetSqlName("SZZ") + " SZZ "
			cQuery += "                WHERE SZZ.D_E_L_E_T_ = ' ' "
			cQuery += "                  AND SZZ.ZZ_FILIAL  = ? "
			cQuery += "                  AND SZZ.ZZ_CODIGO  = SZY.ZY_CODIGO "
			cQuery += "                  AND SZZ.ZZ_TIPO    = 'S' "
			// Duas fases: primeiro os NAO ENVIADOS ("1"), depois os com ERRO de
			// processamento ("3") - decisao do usuario de 26/11/2026, que inverte a
			// de 26/09/2026. Erro de dado quase sempre se repete ate alguem corrigir
			// o cadastro; tentado primeiro, gastava o limite de requisicoes da API e
			// atrasava o que estava certo. Um erro nao segura nada: marca a mensagem
			// e passa para a proxima.
			If nFase == 1
				cStFase := "1"
			Else
				cStFase := "3"
			EndIf
			cQuery += "                  AND SZZ.ZZ_STATUS  = '" + cStFase + "') "

			For nX := 1 To Len(aFeitos)
				cQuery += "   AND SZY.ZY_CODIGO <> '" + aFeitos[nX] + "' "
			Next nX

			cQuery += " ORDER BY SZY.ZY_PRIOR DESC, SZY.ZY_CODIGO "

			oStmt := FWExecStatement():New(ChangeQuery(cQuery))
			oStmt:SetString(1, xFilial("SZY"))
			oStmt:SetString(2, xFilial("SZZ"))

			cAlias := oStmt:OpenAlias()

			If (cAlias)->(Eof())
				cLote := ""
			Else
				cLote  := AllTrim((cAlias)->ZY_CODIGO)
				nPrior := (cAlias)->ZY_PRIOR
			EndIf

			(cAlias)->(dbCloseArea())
			oStmt:Destroy()

			If Empty(cLote)
				If nFase == 1
					// Acabaram os nao enviados: agora os erros, com a lista de
					// lotes feitos zerada - um lote pode ter as duas coisas.
					nFase   := 2
					aFeitos := {}
					Loop
				EndIf
				Exit   // nada pendente
			EndIf

		EndIf

		// ---------------------------------------------------------------
		// A fatia: ate nFatia mensagens pendentes deste lote. O indice 2 poe o
		// status antes da sequencia (ZZ_FILIAL + ZZ_CODIGO + ZZ_STATUS +
		// ZZ_SEQUEN): o dbSeek cai direto no primeiro pendente e mensagem ja
		// executada nem e lida. Primeiro as "1", depois as "3".
		// ---------------------------------------------------------------
		aFila   := {}
		lFatiou := .F.
		nCabe   := nFatia

		If nLimite > 0
			nCabe := Min(nCabe, nLimite - aTotal[1])
		EndIf

		U_BJBATIDA(cInicio, "lote " + cLote + " (peso " + cValToChar(nPrior) + ") - lendo a fila")

		dbSelectArea("SZZ")
		SZZ->(dbSetOrder(2))   // ZZ_FILIAL + ZZ_CODIGO + ZZ_STATUS + ZZ_SEQUEN

		// Que status ler: na fase 1 so os nao enviados, na 2 so os com erro. O
		// Reenviar de um lote (cSeqMae) le os dois.
		If !Empty(cSeqMae)
			aStatus := {"1", "3"}
		ElseIf nFase == 1
			aStatus := {"1"}
		Else
			aStatus := {"3"}
		EndIf

		For nX := 1 To Len(aStatus)

			cStatus := aStatus[nX]

			If SZZ->(dbSeek(xFilial("SZZ") + PadR(cLote, TamSX3("ZZ_CODIGO")[1]) + cStatus))

				While SZZ->(!Eof()) .And. SZZ->ZZ_FILIAL == xFilial("SZZ") .And. ;
					AllTrim(SZZ->ZZ_CODIGO) == cLote .And. SZZ->ZZ_STATUS == cStatus

					If Len(aFila) >= nCabe
						lFatiou := .T.
						Exit
					EndIf

					// Erro que esta chamada ja tentou (executada depois do inicio dela)
					// nao volta agora: senao um lote com mais erros que uma fatia
					// releria as mesmas mensagens para sempre.
					If cStatus == "3" .And. DtoS(SZZ->ZZ_DTEXEC) + " " + SZZ->ZZ_HREXEC >= cInicio
						SZZ->(dbSkip())
						Loop
					EndIf

					If SZZ->ZZ_TIPO == "S"
						nPosCat := aScan(aCat, {|c| c[1] == AllTrim(SZZ->ZZ_ENTID)})
						If nPosCat == 0
							nPosCat := 999
						EndIf
						// O elemento 8 e a chave como esta gravada, com os espacos: e por
						// ela que BJSuperada busca a mesma chave em lote mais novo.
						aAdd(aFila, {SZZ->ZZ_SEQUEN, AllTrim(SZZ->ZZ_ENTID), AllTrim(SZZ->ZZ_CHVORI), ;
							AllTrim(SZZ->ZZ_VERBO), SZZ->ZZ_JSON, AllTrim(SZZ->ZZ_CODIGO), nPosCat, SZZ->ZZ_CHVORI})
					EndIf

					SZZ->(dbSkip())
				End

			EndIf

			If lFatiou
				Exit
			EndIf

		Next nX

		aSort(aFila, , , {|x, y| ;
			Iif(x[7] != y[7], x[7] < y[7], x[1] < y[1]) ;
		})

		// Leu o lote ate o fim nesta volta: o que sobrar nele e erro desta
		// chamada, e ele nao volta nela.
		If !lFatiou
			aAdd(aFeitos, cLote)
		EndIf

		If Len(aFila) == 0
			BJFechaEnv(cLote)
			Loop
		EndIf

		aTotal[1] += Len(aFila)

		If !Empty(cSeqMae)
			cRotulo := "reenvio - "
		ElseIf nFase == 1
			cRotulo := "nao enviados - "
		Else
			cRotulo := "erros - "
		EndIf

		ConOut("[BJPLA] U_BJDRENA " + cRotulo + ;
			"lote " + cLote + " (peso " + cValToChar(nPrior) + ") - " + cValToChar(Len(aFila)) + ;
			" mensagens" + Iif(lFatiou, " (fatia; o lote continua depois)", ""))

		// Regua 1 por entidade, regua 2 pelas mensagens dela. A fila ja vem na
		// ordem do catalogo, entao as mensagens de uma entidade chegam juntas:
		// cada troca de entidade abre um grupo. So o monitor passa oProcess; no
		// agendamento nao ha tela.
		If ValType(oProcess) == "O"
			aGrupos := {}

			For nX := 1 To Len(aFila)
				If Len(aGrupos) == 0 .Or. !(aGrupos[Len(aGrupos)][1] == aFila[nX][2])
					aAdd(aGrupos, {aFila[nX][2], 0})
				EndIf
				aGrupos[Len(aGrupos)][2] += 1
			Next nX

			oProcess:SetRegua1(Len(aGrupos))
			nGrupo := 0
			nNoGrp := 0
		EndIf

		For nX := 1 To Len(aFila)

			If ValType(oProcess) == "O"
				If oProcess:lEnd
					FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Envio do lote " + cLote + " interrompido pelo usuario.", 0, 0, {})
					lParou := .T.
					Exit
				EndIf
				If nX == 1 .Or. !(aFila[nX][2] == aFila[nX - 1][2])
					nGrupo  += 1
					nNoGrp  := 0

					// No minimo 100 mensagens entre repintagens, no maximo 100
					// atualizacoes no grupo. IncRegua2 anda uma casa por chamada,
					// entao a regua conta passos, nao mensagens.
					nPasso  := Max(100, Int(aGrupos[nGrupo][2] / 100))
					nPassos := Int(aGrupos[nGrupo][2] / nPasso)

					If aGrupos[nGrupo][2] % nPasso > 0
						nPassos += 1
					EndIf

					oProcess:IncRegua1("Lote " + cLote + " - " + aGrupos[nGrupo][1] + " - " + ;
						cValToChar(nGrupo) + " de " + cValToChar(Len(aGrupos)) + "...")
					oProcess:SetRegua2(Max(nPassos, 1))
				EndIf

				nNoGrp += 1

				If nNoGrp % nPasso == 0 .Or. nNoGrp == aGrupos[nGrupo][2]
					oProcess:IncRegua2("Registro: " + cValToChar(nNoGrp) + " de " + cValToChar(aGrupos[nGrupo][2]) + ". " + ;
						Transform(Round(nNoGrp * 100 / aGrupos[nGrupo][2], 2), "@E 999.99") + "%")
				EndIf
			EndIf

			// aFila[nX] = {cSequen, cEntid, cChave, cVerbo, cJson, cLote, nPosCat, cChaveGravada}

			// Superada: a mesma chave ja tem mensagem em lote mais novo, que sai
			// (ou saiu) com o estado mais recente. Mandar esta agora seria voltar
			// a plataforma para tras.
			cNovo := BJSuperada(cLote, aFila[nX][2], aFila[nX][8])

			If !Empty(cNovo)
				U_BJGRAVA(aFila[nX][6], aFila[nX][1], "2", 0, "Superada: a mesma chave tem mensagem mais nova no lote " + cNovo + ". Nao enviada.", "")
				nSuper += 1
				Loop
			EndIf

			nPos := aScan(aCat, {|x| x[1] == aFila[nX][2]})

			If nPos == 0
				FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Mensagem " + aFila[nX][1] + " aponta para a entidade " + ;
					aFila[nX][2] + ", que nao esta no catalogo.", 0, 0, {})
				U_BJGRAVA(aFila[nX][6], aFila[nX][1], "3", 0, "Entidade fora do catalogo: " + aFila[nX][2], "")   // erro
				aTotal[3] += 1
				Loop
			EndIf

			aEnt  := aCat[nPos]
			cRota := aEnt[3]

			If "{chave}" $ cRota
				// Rota com a chave no meio, como a do XML da nota:
				// /integracao/notas-saida/{chave}/xml
				cRota := StrTran(cRota, "{chave}", BJUrlChave(aFila[nX][3]))
			ElseIf aFila[nX][4] != "POST"
				// POST cria ou atualiza na rota da entidade. PATCH e DELETE
				// identificam o recurso pela chave no fim da URL.
				cRota += "/" + BJUrlChave(aFila[nX][3])
			EndIf

			If U_BJHTTP(aFila[nX][4], cRota, aFila[nX][5], @cResp, @nHttp, @cErro)

				// A chave de destino da saida e o id que a plataforma atribuiu ao
				// registro. Guardar os dois lados fecha o rastro nas duas direcoes:
				// dada uma chave, saber o id de la; dado o id, saber de onde veio.
				U_BJGRAVA(aFila[nX][6], aFila[nX][1], "2", nHttp, cResp, BJIdPlat(cResp))   // executada
				aTotal[2] += 1

			ElseIf aFila[nX][4] == "DELETE" .And. nHttp == 404

				// O objetivo do DELETE era que o registro nao estivesse la, e nao esta.
				// Nao ha historico do que ja foi enviado antes desta fila existir, entao
				// uma exclusao pode chegar para uma chave que a plataforma nunca conheceu.
				U_BJGRAVA(aFila[nX][6], aFila[nX][1], "2", nHttp, "404 no DELETE: o registro ja nao existia na plataforma.", "")   // executada
				aTotal[2] += 1

			Else

				aTotal[3] += 1

				If nHttp == 400 .Or. nHttp == 404 .Or. nHttp == 409 .Or. nHttp == 422

					// Erro de DADO (processamento): e daquele registro. Fica com
					// erro ("3"), visivel no monitor, e o resto segue - um vendedor
					// inexistente num titulo segurou 104 mil mensagens em 25/09/2026.
					// So volta pelo Reenviar do lote, depois de corrigido o dado.
					U_BJGRAVA(aFila[nX][6], aFila[nX][1], "3", nHttp, cErro, "")   // erro
					FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", ;
						"Mensagem " + aFila[nX][1] + " (entidade " + aFila[nX][2] + ") do lote " + cLote + " recusada: " + cErro, 0, 0, {})

				Else

					// Erro de API ou rede: nao e da mensagem, e vale para todas as
					// seguintes. Ela continua PENDENTE ("1", com a falha anotada) e
					// o proximo envio tenta de novo sozinho - marcar "3" encheria os
					// lotes de erro a cada queda da API, e so o Reenviar manual os
					// tiraria de la. Para a chamada.
					U_BJGRAVA(aFila[nX][6], aFila[nX][1], "1", nHttp, "Falha de API/rede, sera tentada de novo: " + cErro, "")   // continua pendente
					ConOut("[BJPLA] U_BJDRENA parou - HTTP " + cValToChar(nHttp) + " na mensagem " + aFila[nX][1] + ;
						" do lote " + cLote + ": " + cErro)
					lParou := .T.
					Exit

				EndIf

			EndIf

			Sleep(nPausa)

			If nX % 50 == 0
				U_BJBATIDA(cInicio, "lote " + cLote + " (peso " + cValToChar(nPrior) + ") - enviando, " + ;
					cValToChar(nX) + " de " + cValToChar(Len(aFila)))
			EndIf

		Next nX

		// Fecha o lote se nao sobrou pendente; senao ele fica aberto e volta
		// quando for a vez dele.
		BJFechaEnv(cLote)

	End

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Drenagem concluida - lidas: " + cValToChar(aTotal[1]) + ;
		" enviadas: " + cValToChar(aTotal[2]) + ;
		" erros: " + cValToChar(aTotal[3]) + " em " + cValToChar(Round(Seconds() - nSeg, 2)) + "s", 0, 0, {})

	ConOut("[BJPLA] U_BJDRENA fim - lidas: " + cValToChar(aTotal[1]) + " enviadas: " + cValToChar(aTotal[2]) + ;
		" superadas: " + cValToChar(nSuper) + " erros: " + cValToChar(aTotal[3]) + ;
		" em " + cValToChar(Round(Seconds() - nSeg, 0)) + "s" + Iif(lParou, " (interrompido)", ""))

	// Fim da execucao: a plataforma registra a ultima comunicacao do ERP
	U_BJCOMUNICA("envio")

	U_BJBATIDA()
	UnLockByName(cTrava, .T., .F.)

Return aTotal

/*/{Protheus.doc} BJFechaEnv
Atualiza o lote (SZY) pelo que sobrou dele na fila de saida.
Conta as mensagens de saida do lote por status: sem pendente ("1"), o lote
fecha - "3" se ficou alguma com erro, "2" se nao. Com pendente, o status fica
como esta e o lote volta quando for a vez dele. Contar na SZZ, e nao somar o
que esta chamada enviou, e o que da o numero certo depois de varias fatias e
varias chamadas.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@param   cLote, character, ZY_CODIGO do lote
@return  Nil
/*/
Static Function BJFechaEnv(cLote)

	Local aArea  := GetArea()
	Local cQuery := ""
	Local cAlias := ""
	Local oStmt  := Nil
	Local nPend  := 0
	Local nErr   := 0
	Local nOk    := 0

	cQuery := "SELECT ZZ_STATUS, COUNT(*) AS QTD "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_CODIGO  = ? "
	cQuery += "   AND SZZ.ZZ_TIPO    = 'S' "
	cQuery += " GROUP BY ZZ_STATUS "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR(cLote, TamSX3("ZZ_CODIGO")[1]))

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		If (cAlias)->ZZ_STATUS == "1"
			nPend := (cAlias)->QTD
		ElseIf (cAlias)->ZZ_STATUS == "3"
			nErr := (cAlias)->QTD
		ElseIf (cAlias)->ZZ_STATUS == "2"
			nOk := (cAlias)->QTD
		EndIf
		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()

	dbSelectArea("SZY")
	SZY->(dbSetOrder(1))   // ZY_FILIAL + ZY_CODIGO

	If SZY->(dbSeek(xFilial("SZY") + PadR(cLote, TamSX3("ZY_CODIGO")[1])))

		RecLock("SZY", .F.)

		SZY->ZY_DTFIM  := Date()
		SZY->ZY_HRFIM  := Time()
		SZY->ZY_QTDENV := nOk
		SZY->ZY_QTDERR := nErr

		If nPend == 0
			If nErr > 0
				SZY->ZY_STATUS := "3"   // saiu tudo que dava; ficou erro
			Else
				SZY->ZY_STATUS := "2"   // processado
			EndIf
		EndIf

		SZY->(MsUnlock())

	EndIf

	RestArea(aArea)

Return Nil

/*/{Protheus.doc} BJUrlChave
Chave de integracao pronta para ir no caminho da URL (percent-encoding).
A chave e a concatenacao dos campos do X2_UNICO sem tirar os espacos de dentro -
a serie da nota ("1  ") e o formulario (" ") deixam a chave como
"01-000117438-1  -000033-01- -N". Espaco cru na URL e recusado pelo servidor com
400 Bad Request antes de a API ler o corpo. So as pontas sao aparadas, como antes;
a API decodifica e recebe a chave com os espacos de dentro, que e como ela esta gravada.
@type    Static Function
@author  Ricardo P Sotomayor
@since   29/09/2026
@param   cChave, character, ZZ_CHVORI como esta gravado
@return  character, Chave com tudo que nao for letra, numero ou -_.~ em %XX
/*/
Static Function BJUrlChave(cChave)

	Local cHex := "0123456789ABCDEF"
	Local cRet := ""
	Local cCar := ""
	Local nAsc := 0
	Local nI   := 0

	cChave := AllTrim(cChave)

	For nI := 1 To Len(cChave)
		cCar := SubStr(cChave, nI, 1)
		nAsc := Asc(cCar)

		If (nAsc < 128 .And. (IsAlpha(cCar) .Or. IsDigit(cCar))) .Or. cCar $ "-_.~"
			cRet += cCar
		Else
			cRet += "%" + SubStr(cHex, Int(nAsc / 16) + 1, 1) + SubStr(cHex, (nAsc % 16) + 1, 1)
		EndIf
	Next nI

Return cRet

/*/{Protheus.doc} BJSuperada
Diz se a mensagem ja foi superada por outra, da mesma chave, em lote mais novo.
Lote de codigo maior e coleta mais recente, entao a mensagem dele carrega o
estado mais novo do registro. Sem esta checagem, uma carga enviada depois do
dia a dia sobrescreveria na plataforma um titulo baixado ontem com o estado de
antes da baixa. Usa o indice 3 da SZZ para nao varrer a fila.
@type    Static Function
@author  Ricardo P Sotomayor
@since   26/09/2026
@param   cLote , character, ZY_CODIGO do lote da mensagem
@param   cEntid, character, Id da entidade no catalogo
@param   cChave, character, ZZ_CHVORI como esta gravado, com os espacos
@return  character, Codigo do lote mais novo com a mesma chave; vazio se nao ha
/*/
Static Function BJSuperada(cLote, cEntid, cChave)

	Local aArea    := GetArea()
	Local aAreaSZZ := SZZ->(GetArea())
	Local cNovo    := ""
	Local cBusca   := xFilial("SZZ") + "S" + PadR(cEntid, TamSX3("ZZ_ENTID")[1]) + cChave
	Local cLotePad := PadR(cLote, TamSX3("ZZ_CODIGO")[1])

	SZZ->(dbSetOrder(3))   // ZZ_FILIAL + ZZ_TIPO + ZZ_ENTID + ZZ_CHVORI

	If SZZ->(dbSeek(cBusca))
		While SZZ->(!Eof()) .And. SZZ->(ZZ_FILIAL + ZZ_TIPO + ZZ_ENTID + ZZ_CHVORI) == cBusca
			If SZZ->ZZ_CODIGO > cLotePad
				cNovo := AllTrim(SZZ->ZZ_CODIGO)
				Exit
			EndIf
			SZZ->(dbSkip())
		End
	EndIf

	RestArea(aAreaSZZ)
	RestArea(aArea)

Return cNovo

// ===========================================================================
// LOTE
// ===========================================================================

/*/{Protheus.doc} BJLOTE
Envia a fila de saida em blocos por PUT, agrupados por entidade.
@type    User Function
@author  Ricardo P Sotomayor
@since   09/09/2026
@param   nLimite, numeric, Maximo de mensagens lidas da fila nesta passada. Zero le tudo
@param   oProcess, object, MsNewProcess do monitor, para as reguas. Nil no agendamento
@return  array, {nLidas, nEnviadas, nErros}
@example aTotal := U_BJLOTE(0)
/*/
User Function BJLOTE(nLimite, oProcess)

	Local aTotal    := {0, 0, 0}
	Local aFila     := {}
	Local aCat      := U_BJCATALO()
	Local aLote     := {}
	Local aRegistro := {}
	Local aErroIdx  := {}
	Local aErro     := Nil
	Local oReg      := Nil
	Local oEnv      := Nil
	Local oErro     := Nil
	Local cBody     := ""
	Local cResp     := ""
	Local cErro     := ""
	Local nHttp     := 0
	Local nPosCat   := 0
	Local nIni      := 0
	Local nFim      := 0
	Local nIdx      := 0
	Local nPos      := 0
	Local nE        := 0
	Local nL        := 0
	Local aLotes    := {}
	Local cStatus   := ""
	Local cTrava    := "BJPLA_ENVIO"
	Local cInicio   := ""
	Local lOk       := .F.
	Local nT0       := 0
	Local nT1       := 0
	Local nT2       := 0
	Local nX        := 0

	// Parametros lidos aqui, uma vez: dentro dos lacos seriam uma leitura por bloco
	Local nPausa   := GetMV("MV_BJAPI08")   // ms entre requisicoes
	Local nLoteMax := GetMV("MV_BJAPI09")   // registros por PUT

	Default nLimite := 0

	If !AllTrim(Upper(GetMV("MV_BJAPI03"))) == "S"
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Integracao BJ desabilitada (MV_BJAPI03). Lote nao enviado.", 0, 0, {})
		Return aTotal
	EndIf

	// A mesma trava do BJDRENA: os dois leem as mesmas pendentes, e rodando
	// juntos mandariam o mesmo registro duas vezes.
	If !LockByName(cTrava, .T., .F.)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Envio ja em andamento. Envio em bloco ignorado.", 0, 0, {})
		Return aTotal
	EndIf

	cInicio := DtoS(Date()) + " " + Time()
	U_BJBATIDA(cInicio, "em bloco - procurando lotes em aberto")

	// Os lotes em aberto, na ordem do codigo, e dentro de cada um so o que falta
	// sair. Os dois lacos usam o status na frente da chave, entao nada ja
	// executado e lido.
	dbSelectArea("SZY")
	SZY->(dbSetOrder(2))   // ZY_FILIAL + ZY_STATUS + ZY_CODIGO

	For nX := 1 To 2

		If nX == 1
			cStatus := "1"   // nao processado
		Else
			cStatus := "3"   // parou com erro
		EndIf

		If SZY->(dbSeek(xFilial("SZY") + cStatus))
			While SZY->(!Eof()) .And. SZY->ZY_FILIAL == xFilial("SZY") .And. ;
				SZY->ZY_STATUS == cStatus

				aAdd(aLotes, AllTrim(SZY->ZY_CODIGO))
				SZY->(dbSkip())
			End
		EndIf

	Next nX

	aSort(aLotes)

	dbSelectArea("SZZ")
	SZZ->(dbSetOrder(2))   // ZZ_FILIAL + ZZ_CODIGO + ZZ_STATUS + ZZ_SEQUEN

	For nL := 1 To Len(aLotes)

		For nX := 1 To 2

			If nX == 1
				cStatus := "1"   // pendente
			Else
				cStatus := "3"   // com erro
			EndIf

			If SZZ->(dbSeek(xFilial("SZZ") + PadR(aLotes[nL], TamSX3("ZZ_CODIGO")[1]) + cStatus))

				While SZZ->(!Eof()) .And. SZZ->ZZ_FILIAL == xFilial("SZZ") .And. ;
					AllTrim(SZZ->ZZ_CODIGO) == aLotes[nL] .And. SZZ->ZZ_STATUS == cStatus

					If nLimite > 0 .And. Len(aFila) >= nLimite
						Exit
					EndIf

					If SZZ->ZZ_TIPO == "S"
						nPosCat := aScan(aCat, {|c| c[1] == AllTrim(SZZ->ZZ_ENTID)})
						If nPosCat == 0
							nPosCat := 999
						EndIf
						aAdd(aFila, {SZZ->ZZ_SEQUEN, AllTrim(SZZ->ZZ_ENTID), AllTrim(SZZ->ZZ_CHVORI), ;
							AllTrim(SZZ->ZZ_VERBO), SZZ->ZZ_JSON, AllTrim(SZZ->ZZ_CODIGO), nPosCat})

						If Len(aFila) % 5000 == 0
							U_BJBATIDA(cInicio, "em bloco - lendo a fila, " + cValToChar(Len(aFila)) + " lidas")
						EndIf
					EndIf

					SZZ->(dbSkip())
				End

			EndIf

		Next nX

	Next nL

	U_BJBATIDA(cInicio, "em bloco - ordenando " + cValToChar(Len(aFila)) + " mensagens")

	// Lote e sequencia: a ordem em que as mensagens nasceram, ajustada pela ordem de dependencias do catalogo.
	// A posicao no catalogo ja vem no elemento 7: um bloco aninhado ({|c| c[1] == x[2]}) nao enxerga o x
	// do bloco de fora e cai em "variable does not exist X".
	aSort(aFila, , , {|x, y| ;
		Iif(x[7] != y[7], x[7] < y[7], x[6] + x[1] < y[6] + y[1]) ;
	})

	aTotal[1] := Len(aFila)

	If Len(aFila) == 0
		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Nada pendente na fila de saida.", 0, 0, {})
		U_BJBATIDA()
		UnLockByName(cTrava, .T., .F.)
		Return aTotal
	EndIf

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Lote - " + cValToChar(Len(aFila)) + " mensagens de saida na fila.", 0, 0, {})

	// Regua 1 por entidade do catalogo, regua 2 pelos blocos de PUT dela. So o
	// monitor passa oProcess; no agendamento nao ha tela.
	If ValType(oProcess) == "O"
		oProcess:SetRegua1(Len(aCat))
	EndIf

	For nE := 1 To Len(aCat)

		If ValType(oProcess) == "O"
			oProcess:IncRegua1(aCat[nE][2] + " - " + cValToChar(nE) + " de " + cValToChar(Len(aCat)) + "...")
		EndIf

		If !aCat[nE][5] .Or. "{chave}" $ aCat[nE][3]
			Loop
		EndIf

		// As mensagens desta entidade, na ordem em que ja estao na fila
		aLote := {}

		For nX := 1 To Len(aFila)
			If aFila[nX][2] == aCat[nE][1]
				aAdd(aLote, aFila[nX])
			EndIf
		Next nX

		If Len(aLote) == 0
			Loop
		EndIf

		If ValType(oProcess) == "O"
			oProcess:SetRegua2(Int((Len(aLote) + nLoteMax - 1) / nLoteMax))
		EndIf

		nIni := 1

		While nIni <= Len(aLote)

			nFim      := Min(nIni + nLoteMax - 1, Len(aLote))
			aRegistro := {}

			If ValType(oProcess) == "O"
				If oProcess:lEnd
					FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Envio em bloco interrompido pelo usuario.", 0, 0, {})
					Exit
				EndIf
				oProcess:IncRegua2("Registros " + cValToChar(nIni) + " a " + cValToChar(nFim) + " de " + cValToChar(Len(aLote)) + ". " + ;
					Transform(Round(nFim * 100 / Len(aLote), 2), "@E 999.99") + "%")
			EndIf

			nT0 := Seconds()

			For nX := nIni To nFim

				oReg := JsonObject():New()

				If aLote[nX][4] == "DELETE"
					// A API dispensa os demais campos quando excluido vem true - basta a chave.
					oReg["chave"]     := aLote[nX][3]
					oReg["excluido"]  := .T.
				Else
					oReg:FromJson(aLote[nX][5])
				EndIf

				aAdd(aRegistro, oReg)

			Next nX

			oEnv  := JsonObject():New()
			oEnv["registros"] := aRegistro
			cBody := oEnv:ToJson()

			// Tres tempos por bloco, para saber onde a carga gasta: montar o JSON
			// aqui, a API processar o PUT, e gravar o resultado de cada mensagem.
			nT1 := Seconds()
			lOk := U_BJHTTP("PUT", aCat[nE][3], cBody, @cResp, @nHttp, @cErro)
			nT2 := Seconds()

			If lOk

				oErro := JsonObject():New()

				If oErro:FromJson(cResp) == Nil

					aErroIdx := {}
					aErro    := oErro:GetJsonObject("erros")

					If ValType(aErro) == "A"
						For nX := 1 To Len(aErro)
							aAdd(aErroIdx, {aErro[nX]:GetJsonObject("indice"), aErro[nX]:GetJsonObject("mensagem")})
						Next nX
					EndIf

					For nX := nIni To nFim
						nIdx := nX - nIni   // posicao do registro no array enviado, base zero
						nPos := aScan(aErroIdx, {|x| x[1] == nIdx})

						If nPos > 0
							U_BJGRAVA(aLote[nX][6], aLote[nX][1], "3", nHttp, aErroIdx[nPos][2], "")   // erro
							aTotal[3] += 1
						Else
							U_BJGRAVA(aLote[nX][6], aLote[nX][1], "2", nHttp, "Lote HTTP " + cValToChar(nHttp) + " - sem erro para este registro.", "")   // executada
							aTotal[2] += 1
						EndIf
					Next nX

				Else

					// HTTP 2xx mas o corpo nao veio no formato esperado: sem o relatorio
					// por indice ninguem sabe o que realmente entrou, entao nenhuma
					// mensagem deste bloco e marcada como executada por suposicao.
					For nX := nIni To nFim
						U_BJGRAVA(aLote[nX][6], aLote[nX][1], "3", nHttp, "Resposta do lote em formato inesperado: " + cResp, "")   // erro
						aTotal[3] += 1
					Next nX

				EndIf

			Else

				// Envelope recusado (lote vazio, acima do maximo, registro sem
				// chave) ou falha de rede apos as retentativas do BJHTTP: nada
				// deste bloco foi gravado do lado da plataforma.
				For nX := nIni To nFim
					U_BJGRAVA(aLote[nX][6], aLote[nX][1], "3", nHttp, cErro, "")   // erro
					aTotal[3] += 1
				Next nX

			EndIf

			FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Lote " + aCat[nE][1] + " - bloco " + cValToChar(nIni) + " a " + ;
				cValToChar(nFim) + " de " + cValToChar(Len(aLote)) + " - HTTP " + cValToChar(nHttp), 0, 0, {})

			U_BJBATIDA(cInicio, "em bloco - " + aCat[nE][1] + ", " + cValToChar(nFim) + " de " + cValToChar(Len(aLote)))

			ConOut("[BJPLA] Enviar em bloco - " + aCat[nE][1] + " " + cValToChar(nIni) + " a " + cValToChar(nFim) + ;
				" de " + cValToChar(Len(aLote)) + " - HTTP " + cValToChar(nHttp) + ;
				" - montar " + cValToChar(Round(nT1 - nT0, 1)) + "s" + ;
				" | API " + cValToChar(Round(nT2 - nT1, 1)) + "s" + ;
				" | gravar " + cValToChar(Round(Seconds() - nT2, 1)) + "s" + ;
				" | " + cValToChar(Round(Len(cBody) / 1024, 0)) + " KB")

			Sleep(nPausa)

			nIni := nFim + 1

		End

	Next nE

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Lote concluido - enviadas: " + cValToChar(aTotal[2]) + ;
		" erros: " + cValToChar(aTotal[3]), 0, 0, {})

	// Fecha os lotes que este envio tocou e que ficaram sem pendente. Antes o
	// Enviar em Bloco nunca fechava: o lote ficava amarelo no browse com tudo
	// ja enviado.
	aLotes := {}

	For nX := 1 To Len(aFila)
		If aScan(aLotes, {|c| c == aFila[nX][6]}) == 0
			aAdd(aLotes, aFila[nX][6])
		EndIf
	Next nX

	For nX := 1 To Len(aLotes)
		BJFechaEnv(aLotes[nX])
	Next nX

	// Fim da execucao: a plataforma registra a ultima comunicacao do ERP
	U_BJCOMUNICA("envio em bloco")

	U_BJBATIDA()
	UnLockByName(cTrava, .T., .F.)

Return aTotal

/*/{Protheus.doc} BJIdPlat
Extrai da resposta o id que a plataforma atribuiu ao registro.
@type    Static Function
@author  Ricardo P Sotomayor
@since   01/09/2026
@param   cResp, character, Corpo da resposta da API
@return  character, Id da plataforma, ou vazio
/*/
Static Function BJIdPlat(cResp)

	Local cRet  := ""
	Local oJson := Nil
	Local oDado := Nil

	Default cResp := ""

	If Empty(cResp)
		Return ""
	EndIf

	oJson := JsonObject():New()

	If oJson:FromJson(cResp) == Nil

		// O contrato devolve ora o objeto direto, ora dentro de "data"
		If ValType(oJson:GetJsonObject("id")) == "C"
			cRet := oJson:GetJsonObject("id")
		Else
			oDado := oJson:GetJsonObject("data")

			If ValType(oDado) == "J" .And. ValType(oDado:GetJsonObject("id")) == "C"
				cRet := oDado:GetJsonObject("id")
			EndIf
		EndIf

	EndIf

	oJson := Nil

Return Left(AllTrim(cRet), TamSX3("ZZ_CHVDES")[1])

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

/*/{Protheus.doc} BJEXPTOARQ
Exporta as mensagens de um lote da SZZ para um arquivo TXT em disco e atualiza o status na SZY e SZZ.
@type    User Function
@author  Ricardo P Sotomayor
@since   22/09/2026
@param   cSeqMae , character, ZY_CODIGO do lote a exportar
@param   cCaminho, character, Caminho completo do arquivo TXT destino
@return  array, {nLidas, nExportadas, nErros}
@example aTot := U_BJEXPTOARQ("000000001", "C:\temp\lote.txt")
/*/
User Function BJEXPTOARQ(cSeqMae, cCaminho)

	Local aTotal    := {0, 0, 0}
	Local cQuery    := ""
	Local cAlias    := ""
	Local cLine     := ""
	Local nHandle   := -1
	Local oStmt     := Nil

	Default cSeqMae  := ""
	Default cCaminho := ""

	If Empty(cSeqMae) .Or. Empty(cCaminho)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Parametros invalidos para exportacao em TXT.", 0, 0, {})
		Return aTotal
	EndIf

	nHandle := fCreate(cCaminho)

	If nHandle < 0
		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Nao foi possivel criar o arquivo: " + cCaminho, 0, 0, {})
		aTotal[3] += 1
		Return aTotal
	EndIf

	cQuery := "SELECT ZZ_FILIAL, ZZ_CODIGO, ZZ_SEQUEN, ZZ_TIPO, ZZ_ENTID, ZZ_CHVORI, ZZ_VERBO, ZZ_JSON "
	cQuery += "  FROM " + RetSqlName("SZZ") + " SZZ "
	cQuery += " WHERE SZZ.D_E_L_E_T_ = ' ' "
	cQuery += "   AND SZZ.ZZ_FILIAL  = ? "
	cQuery += "   AND SZZ.ZZ_CODIGO  = ? "
	cQuery += " ORDER BY ZZ_SEQUEN "

	oStmt := FWExecStatement():New(ChangeQuery(cQuery))
	oStmt:SetString(1, xFilial("SZZ"))
	oStmt:SetString(2, PadR(cSeqMae, TamSX3("ZZ_CODIGO")[1]))

	cAlias := oStmt:OpenAlias()

	While (cAlias)->(!Eof())
		aTotal[1] += 1

		cLine := '{"lote":"' + AllTrim((cAlias)->ZZ_CODIGO) + '",'
		cLine += '"seq":"' + AllTrim((cAlias)->ZZ_SEQUEN) + '",'
		cLine += '"entidade":"' + AllTrim((cAlias)->ZZ_ENTID) + '",'
		cLine += '"verbo":"' + AllTrim((cAlias)->ZZ_VERBO) + '",'
		cLine += '"chave":"' + AllTrim((cAlias)->ZZ_CHVORI) + '",'
		cLine += '"payload":' + AllTrim((cAlias)->ZZ_JSON) + '}' + CRLF

		If fWrite(nHandle, cLine) > 0
			aTotal[2] += 1
			// Marca a mensagem como executada/exportada
			U_BJGRAVA((cAlias)->ZZ_CODIGO, (cAlias)->ZZ_SEQUEN, "2", 200, "Exportado para arquivo TXT: " + cCaminho, "")
		Else
			aTotal[3] += 1
			U_BJGRAVA((cAlias)->ZZ_CODIGO, (cAlias)->ZZ_SEQUEN, "3", 500, "Erro ao gravar no arquivo TXT: " + cCaminho, "")
		EndIf

		(cAlias)->(dbSkip())
	End

	(cAlias)->(dbCloseArea())
	oStmt:Destroy()
	fClose(nHandle)

	// Se exportou e nao teve erro, atualiza a SZY
	dbSelectArea("SZY")
	SZY->(dbSetOrder(1)) // ZY_FILIAL + ZY_CODIGO
	If SZY->(dbSeek(xFilial("SZY") + PadR(cSeqMae, TamSX3("ZY_CODIGO")[1])))
		RecLock("SZY", .F.)
		SZY->ZY_DTFIM  := Date()
		SZY->ZY_HRFIM  := Time()
		SZY->ZY_QTDENV := aTotal[2]
		SZY->ZY_QTDERR := aTotal[3]
		If aTotal[3] == 0
			SZY->ZY_STATUS := "2" // Processado
		Else
			SZY->ZY_STATUS := "3" // Erro
		EndIf
		SZY->(MsUnlock())
	EndIf

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Exportacao concluida - Lote " + cSeqMae + " - Exportadas: " + cValToChar(aTotal[2]) + " Erros: " + cValToChar(aTotal[3]), 0, 0, {})

Return aTotal

/*/{Protheus.doc} BJIMPDOARQ
Importa mensagens de um arquivo TXT gerado pela Plataforma BJ e enfileira/executa na SZY/SZZ.
@type    User Function
@author  Ricardo P Sotomayor
@since   22/09/2026
@param   cCaminho, character, Caminho completo do arquivo TXT a importar
@return  array, {nLidos, nEnfileirados, nErros}
@example aTot := U_BJIMPDOARQ("C:\temp\import.txt")
/*/
User Function BJIMPDOARQ(cCaminho)

	Local aTotal    := {0, 0, 0}
	Local cLine     := ""
	Local cSeqMae   := ""
	Local cQuerySeq := ""
	Local cAliasSeq := ""
	Local cEntidad  := ""
	Local cVerbo    := ""
	Local cChave    := ""
	Local cPayload  := ""
	Local nTamSeq   := 0
	Local oStmtSeq  := Nil
	Local oJson     := Nil
	Local oPayload  := Nil

	Default cCaminho := ""

	If Empty(cCaminho) .Or. !File(cCaminho)
		FwLogMsg("WARN", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Arquivo de importacao invalido ou inexistente: " + cCaminho, 0, 0, {})
		Return aTotal
	EndIf

	// Abre novo lote SZY para a importacao
	nTamSeq := TamSX3("ZY_CODIGO")[1]
	If nTamSeq <= 0
		nTamSeq := 9
	EndIf

	cQuerySeq := "SELECT MAX(ZY_CODIGO) AS MAXSEQ FROM " + RetSqlName("SZY") + " SZY WHERE SZY.D_E_L_E_T_ = ' ' AND SZY.ZY_FILIAL = ? "
	oStmtSeq  := FWExecStatement():New(ChangeQuery(cQuerySeq))
	oStmtSeq:SetString(1, xFilial("SZY"))
	cAliasSeq := oStmtSeq:OpenAlias()

	If (cAliasSeq)->(!Eof()) .And. !Empty((cAliasSeq)->MAXSEQ)
		cSeqMae := Soma1(PadL(AllTrim((cAliasSeq)->MAXSEQ), nTamSeq, "0"))
	Else
		cSeqMae := StrZero(1, nTamSeq)
	EndIf
	(cAliasSeq)->(dbCloseArea())
	oStmtSeq:Destroy()

	dbSelectArea("SZY")
	RecLock("SZY", .T.)
	SZY->ZY_FILIAL := xFilial("SZY")
	SZY->ZY_CODIGO := cSeqMae
	SZY->ZY_DTINI  := Date()
	SZY->ZY_HRINI  := Time()
	SZY->ZY_STATUS := "1"
	SZY->(MsUnlock())

	// Le arquivo linha por linha usando FT_FUse
	FT_FUse(cCaminho)
	FT_FGoTop()

	While !FT_FEOF()
		cLine := AllTrim(FT_FReadLN())
		If !Empty(cLine)
			aTotal[1] += 1
			oJson := JsonObject():New()
			If oJson:FromJson(cLine) == Nil
				cEntidad := AllTrim(cValToChar(oJson:GetJsonObject("entidade")))
				cVerbo   := AllTrim(cValToChar(oJson:GetJsonObject("verbo")))
				cChave   := AllTrim(cValToChar(oJson:GetJsonObject("chave")))
				oPayload := oJson:GetJsonObject("payload")

				If ValType(oPayload) == "J"
					cPayload := oPayload:ToJson()
				Else
					cPayload := AllTrim(cValToChar(oPayload))
				EndIf

				If Empty(cVerbo)
					cVerbo := "POST"
				EndIf

				If U_BJENFILA(cSeqMae, "E", cEntidad, cChave, cVerbo, cPayload)
					aTotal[2] += 1
				Else
					aTotal[3] += 1
				EndIf
			Else
				aTotal[3] += 1
			EndIf
			oJson := Nil
		EndIf
		FT_FSKIP()
	End

	FT_FUse()

	// Atualiza lote SZY
	dbSelectArea("SZY")
	SZY->(dbSetOrder(1))
	If SZY->(dbSeek(xFilial("SZY") + cSeqMae))
		RecLock("SZY", .F.)
		SZY->ZY_DTFIM   := Date()
		SZY->ZY_HRFIM   := Time()
		SZY->ZY_QTDLIDO := aTotal[1]
		SZY->ZY_QTDENV  := aTotal[2]
		SZY->ZY_QTDERR  := aTotal[3]
		If aTotal[3] == 0
			SZY->ZY_STATUS := "2"
		Else
			SZY->ZY_STATUS := "3"
		EndIf
		SZY->(MsUnlock())
	EndIf

	// Processa mensagens de entrada recebidas
	If aTotal[2] > 0
		U_BJRETORNO()
	EndIf

	FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Importacao de arquivo concluida - Lote " + cSeqMae + " - Lidos: " + cValToChar(aTotal[1]) + " Enfileirados: " + cValToChar(aTotal[2]), 0, 0, {})

Return aTotal



// ===========================================================================
// CARGA POR ARQUIVO
// ===========================================================================

/*/{Protheus.doc} BJCARGARQ
Carga inicial por arquivo: para cada entidade do catalogo, na ordem de carga,
le a origem pelo mapeador, grava as linhas num arquivo (JSON Lines), compacta
se a build tiver gzip e sobe para POST /integracao/cargas. A plataforma guarda
o arquivo, responde 202 e processa em segundo plano, uma carga por vez por
empresa, na ordem de chegada - e isso que preserva a dependencia entre as
entidades. Nada passa pela SZZ.
Opcao EXTRA de envio (decisao do usuario, 28/09/2026): a fila, o Enviar em
Bloco e o PUT continuam como estao. Ver
docs/planos/2026-09-28-carga-por-arquivo.md.
Mesmo recorte da carga pela fila: o corte do MV_BJAPI14 (U_BJCORTE) e sem
excluidos - a plataforma esta vazia, nao ha o que excluir la.
Terminados os envios, TODOS aceitos, grava um lote na SZY so com a marca
d'agua (inicio - 10 min, U_BJMARGEM) e sem mensagens: a partir dela o
U_BJVARRE segue incremental. Um envio recusado para tudo ali e nao grava a
marca - rodar de novo refaz a carga inteira, e o upsert por chave nao duplica.
Aceito e o arquivo, nao cada registro: o que o schema ou a gravacao recusar
fica na lista de erros da carga (GET /integracao/cargas/{id}/erros).
@type    User Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   oProcess, object, MsNewProcess do monitor, para as reguas. Nil fora dele
@return  array, {nEntidades, nRegistros, nArquivos, cFalha, aCargas}. aCargas = {cEntidade, nParte, cId, nLinhas} de cada arquivo aceito; cFalha vazio quando tudo foi aceito
@example aTot := U_BJCARGARQ()
/*/
User Function BJCARGARQ(oProcess)

	Local aTotal    := {0, 0, 0, "", {}}
	Local aCat      := U_BJCATALO()
	Local aDados    := {}
	Local aArq      := {}
	Local bColeta   := Nil
	Local oReg      := Nil
	Local cEntid    := ""
	Local cLinha    := ""
	Local cBuf      := ""
	Local cMarca    := ""
	Local cMarcaNova := ""
	Local cAgora    := ""
	Local cLote     := ""
	Local cTrava    := "BJPLA_COLETA"
	Local dAgora    := CToD("")
	Local nAgora    := 0
	Local nE        := 0
	Local nX        := 0
	Local nSeg      := Seconds()

	// Parte do arquivo, em bytes de TEXTO. O arquivo inteiro e lido numa string
	// para o envio, e o teto da string no AppServer e o MaxStringSize do
	// appserver.ini (em MB) - 8 MB cabe no padrao. Compactado, cada parte fica
	// perto de 1 MB. Entidade maior vira mais de um arquivo; a plataforma os
	// processa na ordem de chegada, entao as partes entram na ordem.
	Local nMaxParte := 8 * 1024 * 1024

	If !AllTrim(Upper(GetMV("MV_BJAPI03"))) == "S"
		aTotal[4] := "Integracao BJ desabilitada (MV_BJAPI03)."
		Return aTotal
	EndIf

	// A trava da coleta: com o U_BJVARRE agendado rodando junto, ele acharia a
	// SZY sem marca e comecaria a carga PELA FILA, ao mesmo tempo que esta.
	If !LockByName(cTrava, .T., .F.)
		aTotal[4] := "Ha uma coleta em andamento (trava " + cTrava + "). Aguarde ela terminar."
		Return aTotal
	EndIf

	// Um instante so para a carga inteira, como na coleta: todas as entidades
	// leem ate ele, e a marca que fica e ele menos 10 minutos.
	dAgora     := Date()
	nAgora     := Seconds()
	cAgora     := Left(StrTran(StrTran(FWTimeStamp(6, dAgora, Time()), "T", " "), "Z", ""), 19)
	cMarcaNova := U_BJMARGEM(dAgora, nAgora)
	cMarca     := U_BJCORTE("U_BJCARGARQ")

	If !ExistDir("\bjcarga")
		MakeDir("\bjcarga")
	EndIf

	ConOut("[BJPLA] U_BJCARGARQ inicio - thread " + cValToChar(ThreadId()) + " - empresa/filial " + cEmpAnt + "/" + cFilAnt + ;
		" - corte '" + cMarca + "' ate '" + cAgora + "'")

	If ValType(oProcess) == "O"
		oProcess:SetRegua1(Len(aCat))
	EndIf

	For nE := 1 To Len(aCat)

		If ValType(oProcess) == "O"
			If oProcess:lEnd
				aTotal[4] := "Interrompida pelo usuario antes de " + aCat[nE][2] + "."
				Exit
			EndIf
			oProcess:IncRegua1(aCat[nE][2] + " - " + cValToChar(nE) + " de " + cValToChar(Len(aCat)) + "...")
		EndIf

		// Inativa no catalogo, ou rota por chave (XML da nota): fora da carga
		// por arquivo - o XML continua pelo caminho atual.
		If !aCat[nE][5] .Or. "{chave}" $ aCat[nE][3]
			Loop
		EndIf

		// No arquivo a entidade vai pelo nome da ROTA, nao pelo id do catalogo:
		// "condicoes-pagamento", e nao "condicoes-pagto".
		cEntid := SubStr(aCat[nE][3], Len("/integracao/") + 1)

		If ValType(oProcess) == "O"
			oProcess:SetRegua2(1)
			oProcess:IncRegua2("Lendo " + aCat[nE][2] + " na origem...")
		EndIf

		// O mapeador, como na coleta: marca = corte, fim = agora, sem excluidos
		bColeta := &("{|cRef, cChv, cFim, lDel| " + aCat[nE][4] + "(cRef, cChv, cFim, lDel) }")
		aDados  := Eval(bColeta, cMarca, "", cAgora, .F.)

		If ValType(aDados) != "A"
			aTotal[4] := "Mapeador " + aCat[nE][4] + " nao devolveu array (" + cEntid + ")."
			Exit
		EndIf

		aTotal[1] += 1

		If Len(aDados) == 0
			ConOut("[BJPLA] U_BJCARGARQ " + cEntid + " - nada a enviar")
			Loop
		EndIf

		If ValType(oProcess) == "O"
			oProcess:SetRegua2(Int((Len(aDados) + 999) / 1000))
		EndIf

		// aArq = {nHandle, cCaminho, nBytes, nLinhas, nParte}: a parte aberta agora
		aArq := {-1, "", 0, 0, 0}
		cBuf := ""

		For nX := 1 To Len(aDados)

			// aDados[nX] = {cChaveRegistro, oJsonPayload, cVerbo}. Sem excluidos
			// na leitura nao deveria vir DELETE, mas se vier vai como no PUT.
			If aDados[nX][3] == "DELETE"
				oReg := JsonObject():New()
				oReg["chave"]    := aDados[nX][1]
				oReg["excluido"] := .T.
				cLinha := oReg:ToJson()
				oReg   := Nil
			Else
				cLinha := aDados[nX][2]:ToJson()
			EndIf

			cLinha := '{"entidade":"' + cEntid + '","registro":' + cLinha + '}' + Chr(10)

			// Parte cheia: fecha, sobe e abre a proxima
			If aArq[1] >= 0 .And. aArq[3] + Len(cBuf) + Len(cLinha) > nMaxParte
				If !BJFechaPar(aArq, @cBuf, cEntid, aTotal)
					Exit
				EndIf
			EndIf

			If aArq[1] < 0 .And. !BJAbrePart(aArq, cEntid, aTotal)
				Exit
			EndIf

			cBuf    += cLinha
			aArq[4] += 1

			// Grava em pedacos de 512 KB, nao linha a linha
			If Len(cBuf) >= 524288
				fWrite(aArq[1], cBuf)
				aArq[3] += Len(cBuf)
				cBuf := ""
			EndIf

			// IncRegua2 anda uma casa por chamada: a regua e dimensionada em
			// milhares, e anda a cada mil registros.
			If ValType(oProcess) == "O" .And. nX % 1000 == 0
				oProcess:IncRegua2(cEntid + " - " + cValToChar(nX) + " de " + cValToChar(Len(aDados)))
			EndIf

		Next nX

		If Empty(aTotal[4]) .And. aArq[1] >= 0
			BJFechaPar(aArq, @cBuf, cEntid, aTotal)
		EndIf

		aTotal[2] += Len(aDados)
		aDados    := {}

		If !Empty(aTotal[4])
			// Parte aberta que nao chegou a subir fica no disco, para conferir
			If aArq[1] >= 0
				fClose(aArq[1])
			EndIf
			Exit
		EndIf

	Next nE

	If Empty(aTotal[4])

		// Tudo aceito: o lote so com a marca. Fecha "2" (nada a enviar) e o
		// U_BJVARRE passa a ler dela em diante.
		cLote := U_BJABRELT(0)

		dbSelectArea("SZY")
		SZY->(dbSetOrder(1))   // ZY_FILIAL + ZY_CODIGO

		If SZY->(dbSeek(xFilial("SZY") + cLote))
			RecLock("SZY", .F.)
			SZY->ZY_DTFIM   := Date()
			SZY->ZY_HRFIM   := Time()
			SZY->ZY_QTDLIDO := aTotal[2]
			SZY->ZY_QTDENV  := aTotal[2]
			SZY->ZY_QTDERR  := 0
			SZY->ZY_STATUS  := "2"          // processado
			SZY->ZY_MARCA   := cMarcaNova   // inicio - 10 min
			SZY->(MsUnlock())
		EndIf

		FwLogMsg("INFO", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Carga por arquivo concluida - " + cValToChar(aTotal[3]) + " arquivos, " + ;
			cValToChar(aTotal[2]) + " registros - marca " + cMarcaNova + " no lote " + cLote, 0, 0, {})

	Else

		FwLogMsg("ERROR", /*cTransactionId*/, "BJPLA", FunName(), "", "01", "Carga por arquivo parou: " + aTotal[4], 0, 0, {})

	EndIf

	ConOut("[BJPLA] U_BJCARGARQ fim - " + cValToChar(aTotal[3]) + " arquivos aceitos, " + cValToChar(aTotal[2]) + " registros, " + ;
		cValToChar(Round(Seconds() - nSeg, 1)) + "s" + Iif(Empty(aTotal[4]), " - marca " + cMarcaNova, " - PAROU: " + aTotal[4]))

	UnLockByName(cTrava, .T., .F.)

Return aTotal

/*/{Protheus.doc} BJAbrePart
Abre o arquivo da proxima parte de uma entidade, em \bjcarga.
Arrays vao por referencia em ADVPL: aArq e aTotal voltam alterados.
@type    Static Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   aArq  , array    , {nHandle, cCaminho, nBytes, nLinhas, nParte}
@param   cEntid, character, Entidade (nome da rota)
@param   aTotal, array    , Totais do U_BJCARGARQ - a falha vai em aTotal[4]
@return  logical, .T. se abriu
/*/
Static Function BJAbrePart(aArq, cEntid, aTotal)

	aArq[5] += 1
	aArq[2] := "\bjcarga\" + cEntid + "_" + DtoS(Date()) + StrTran(Time(), ":", "") + "_" + StrZero(aArq[5], 3) + ".jsonl"
	aArq[3] := 0
	aArq[4] := 0
	aArq[1] := fCreate(aArq[2])

	If aArq[1] < 0
		aTotal[4] := "Nao foi possivel criar " + aArq[2] + " (fError " + cValToChar(fError()) + ")."
		Return .F.
	EndIf

Return .T.

/*/{Protheus.doc} BJFechaPar
Fecha a parte aberta, compacta se der e sobe para a plataforma.
Arrays vao por referencia em ADVPL: aArq e aTotal voltam alterados.
@type    Static Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   aArq  , array    , {nHandle, cCaminho, nBytes, nLinhas, nParte}. Volta com o handle -1
@param   cBuf  , character, [Referencia] Linhas ainda nao gravadas. Volta vazio
@param   cEntid, character, Entidade (nome da rota)
@param   aTotal, array    , Totais do U_BJCARGARQ
@return  logical, .T. se a plataforma aceitou o arquivo
/*/
Static Function BJFechaPar(aArq, cBuf, cEntid, aTotal)

	Local cEnvio  := ""
	Local cTipo   := "application/x-ndjson"
	Local cCorpo  := ""
	Local cResp   := ""
	Local cErro   := ""
	Local cId     := ""
	Local nHttp   := 0
	Local nEnvio  := 0
	Local lOk     := .F.
	Local oResp   := Nil

	If !Empty(cBuf)
		fWrite(aArq[1], cBuf)
		aArq[3] += Len(cBuf)
		cBuf := ""
	EndIf

	fClose(aArq[1])
	aArq[1] := -1

	// Compacta se a build tiver como. Sem gzip a carga funciona igual, so maior:
	// a API reconhece o compactado pelos dois primeiros bytes e aceita os dois.
	cEnvio := BJGzip(aArq[2])

	If !(cEnvio == aArq[2])
		cTipo := "application/gzip"
	EndIf

	cCorpo := BJLeArq(cEnvio)
	nEnvio := Len(cCorpo)

	If nEnvio == 0
		aTotal[4] := "Nao foi possivel ler " + cEnvio + " para o envio (acima do MaxStringSize do appserver.ini?)."
		Return .F.
	EndIf

	lOk := U_BJHTTP("POST", "/integracao/cargas?descricao=" + cEntid + "-parte-" + cValToChar(aArq[5]), ;
		cCorpo, @cResp, @nHttp, @cErro, cTipo)

	cCorpo := ""

	ConOut("[BJPLA] U_BJCARGARQ " + cEntid + " parte " + cValToChar(aArq[5]) + " - " + cValToChar(aArq[4]) + " linhas, " + ;
		cValToChar(Round(aArq[3] / 1024, 0)) + " KB de texto, " + cValToChar(Round(nEnvio / 1024, 0)) + " KB enviados (" + cTipo + ") - HTTP " + cValToChar(nHttp))

	If !lOk
		// O arquivo fica no disco: e o que foi recusado, e o erro da API diz a linha
		aTotal[4] := cEntid + " parte " + cValToChar(aArq[5]) + " recusada - HTTP " + cValToChar(nHttp) + " - " + cErro + ;
			" (arquivo em " + aArq[2] + ")"
		Return .F.
	EndIf

	oResp := JsonObject():New()

	If oResp:FromJson(cResp) == Nil .And. ValType(oResp["id"]) == "C"
		cId := oResp["id"]
	EndIf

	oResp := Nil

	aTotal[3] += 1
	aAdd(aTotal[5], {cEntid, aArq[5], cId, aArq[4]})

	// Aceito: a plataforma ja guardou o arquivo, a copia local nao serve mais
	fErase(aArq[2])
	If !(cEnvio == aArq[2])
		fErase(cEnvio)
	EndIf

	Sleep(GetMV("MV_BJAPI08"))   // a mesma pausa entre requisicoes do envio

Return .T.

/*/{Protheus.doc} BJGzip
Compacta o arquivo em gzip, se a build do AppServer tiver como.
A funcao de compactacao disponivel varia com a build (decisao em aberto no
plano de 28/09/2026). Por isso a chamada vai protegida, e o resultado so vale
se comecar pelos bytes do gzip (1f 8b) - o mesmo teste que a API faz. Fora
disso, manda o texto.
@type    Static Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   cArq, character, Arquivo de texto
@return  character, Caminho do .gz, ou o proprio cArq quando nao compactou
/*/
Static Function BJGzip(cArq)

	Local cGz    := cArq + ".gz"
	Local cCab   := ""
	Local nH     := -1
	Local lOk    := .F.
	Local bErro  := ErrorBlock({|e| Break(e)})

	Begin Sequence
		If FindFunction("GzCompress")
			lOk := GzCompress(cArq, cGz)
		EndIf
	Recover
		lOk := .F.
	End Sequence

	ErrorBlock(bErro)

	If ValType(lOk) != "L" .Or. !lOk .Or. !File(cGz)
		Return cArq
	EndIf

	nH := fOpen(cGz, 0)   // leitura

	If nH >= 0
		cCab := Space(2)
		fRead(nH, @cCab, 2)
		fClose(nH)
	EndIf

	If !(cCab == Chr(31) + Chr(139))
		ConOut("[BJPLA] U_BJCARGARQ GzCompress nao gerou gzip - enviando texto")
		fErase(cGz)
		Return cArq
	EndIf

Return cGz

/*/{Protheus.doc} BJLeArq
Le um arquivo inteiro numa string.
@type    Static Function
@author  Ricardo P Sotomayor
@since   28/09/2026
@param   cArq, character, Caminho do arquivo
@return  character, Conteudo, ou vazio se nao abriu ou nao leu tudo
/*/
Static Function BJLeArq(cArq)

	Local cRet := ""
	Local nH   := fOpen(cArq, 0)   // leitura
	Local nTam := 0

	If nH < 0
		Return ""
	EndIf

	nTam := fSeek(nH, 0, 2)   // fim: o tamanho
	fSeek(nH, 0, 0)

	cRet := Space(nTam)

	If fRead(nH, @cRet, nTam) != nTam
		cRet := ""
	EndIf

	fClose(nH)

Return cRet
