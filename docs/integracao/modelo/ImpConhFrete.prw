#INCLUDE "PROTHEUS.CH"
#include "rwmake.ch"
#INCLUDE "XMLXFUN.CH"
#Include "TbiConn.ch"

/*/
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³ImpConhFrtº Autor ³ Marcelo Vinholi    º Data ³  24/09/2013 º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDescricao ³ Rotina para importação do XML do CTE de venda              º±±
±±º          ³ Somente para CTe de venda. CTe de compra em desenvolvimentoº±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ Compras                                                    º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
/*/

User Function ImpConhFrt

//Form
Local aSays    := {}
Local aButtons := {}
Local nOpca    :=  0

//Local aFiles := {}
//Local oDlg	:= Nil
Private _aResDet	:= {}
Private _cNomeLog	:= "LogCTEimp" + AllTrim(cEmpAnt) + AllTrim(cFilAnt) + "-" + AllTrim(Str(Year(Date()))) + ".log"
Private _cPerg	:= "IMPFRT001"
Private cTitulo := "Importação de CTe"
Private cTes    := ""      
Private _lEnd   := .T.

If !EXISTDIR("c:\XmlFrete")
	nRet	:= MakeDir("C:\XmlFrete")
EndIf

/*PutSX1 - Criação de pergunta no arquivo SX1 ( < cGrupo>, < cOrdem>, < cPergunt>, < cPergSpa>, < cPergEng>, < cVar>, < cTipo>, < nTamanho>, [ nDecimal], [ nPreSel], < cGSC>, [ cValid], [ cF3], [ cGrpSXG], [ cPyme], < cVar01>, [ cDef01], [ cDefSpa1], [ cDefEng1], [ cCnt01], [ cDef02], [ cDefSpa2], [ cDefEng2], [ cDef03], [ cDefSpa3], [ cDefEng3], [ cDef04], [ cDefSpa4], [ cDefEng4], [ cDef05], [ cDefSpa5], [ cDefEng5], [ aHelpPor], [ aHelpEng], [ aHelpSpa], [ cHelp] )*/
//PutSx1(_cPerg,"01","TES Com Cred ICMS"	,"","","MV_CH1","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR01","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"02","TES Sem Cred ICMS"	,"","","MV_CH2","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR02","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"03","TES ICMS na Base"	,"","","MV_CH3","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR03","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"03","Vencimento"		 	,"","","MV_CH3","D",008						,0,0,"G","NaoVazio().and.MV_PAR03 >= dDatabase"		,""		,"","","MV_PAR03","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"04","Natureza"		 	,"","","MV_CH4","C",TamSx3('E2_NATUREZ')[1]	,0,0,"G","NaoVazio()"								,"SED"	,"","","MV_PAR04","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"05","Produto Frete"	 	,"","","MV_CH5","C",TamSx3('D1_COD')[1]		,0,0,"G","NaoVazio()"								,"SB1"	,"","","MV_PAR05","","","",""," "," "," "," "," "," "," "," ","","","","")
//PutSx1(_cPerg,"06","Condição de Pgto"	,"","","MV_CH6","C",TamSx3('F1_COND')[1]	,0,0,"G","NaoVazio()"								,"SE4"	,"","","MV_PAR06","","","",""," "," "," "," "," "," "," "," ","","","","")

If !Pergunte(_cPerg)
	Aviso(cTitulo,"Processo cancelado pelo usuario",{"OK"},2,"Cancelado pelo usuario.")
	Return
EndIf

DBSelectArea("SF1")

AADD(aSays,"Rotina de importação de CTE de despesa.")

AADD(aButtons, { 5,.T.,{|| pergunte(_cPerg,.T.) } } )
AADD(aButtons, { 1,.T.,{|o| nOpca:= 1,o:oWnd:End()}} )
AADD(aButtons, { 2,.T.,{|o| o:oWnd:End() }} )

//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
//³ Inicializa o log de processamento                            ³
//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
ProcLogIni( aButtons )                                                                               

FormBatch( cTitulo, aSays, aButtons )

If nOpca == 1
	ProcLogAtu("INICIO")
	ImportaCT()
	ProcLogAtu("FIM")
Else
	Aviso(cTitulo,"Processo cancelado pelo usuario",{"OK"},2,"Cancelado pelo usuario.")
End
Return


Static Function ImportaCT

Processa({| _lEnd | ImpCTe()}, "Importando CTe")

Return


Static Function ImpCTe
Local oXml
Local oCT
Local oIdent
Local oDestino
Local oTotal
Local oAutoriz
Local oImp
Local nBaseICM
Local nCredIcm
Local nX
Local cCSTICM
Local cXML

Private nPICM
Private oEmitente//oEmitente
Private	cError      := ""
Private	cWarning    := ""
Private	_cUfOrig    := ""
Private	_cMunOrig   := ""
Private	_cUfDest    := ""
Private	_cMunDest   := ""    
Private lMSErroAuto := .F.
Private _CnpjEmit   //Private lMSHelpAuto := .T.
Private aFiles
// Procura arquivos .xml na pasta abaixo
// Se a pasta não existir, não prossegue
If !EXISTDIR("c:\XmlFrete")
	ProcLogAtu("ERRO","Não encontrada","Pasta de origem dos XMLs não encontrada.")
	Aviso("Não encontrada","Pasta de origem dos XMLs não encontrada. Verifique",{"Ok"},2,"c:\XmlFrete\")
	Return
EndIf

aFiles := Directory("c:\XmlFrete\*.xml")

// Se não tiver arquivos, não prossegue
If Len(aFiles) = 0
	ProcLogAtu("ERRO","Sem arquivos","Nenhum arquivo .XML foi encontrado na pasta de origem")
	Aviso("Sem arquivos","Nenhum arquivo .XML foi encontrado na pasta de origem. Verifique",{"Ok"},2,"c:\XmlFrete\")
	Return
EndIf

For nX := 1 to Len(aFiles)
	
	// Salva o arquivo na pasta temporária
	// Necessário, pois o XmlParserFile só pega a rootpath do microsiga
	cFile	:= "c:\XmlFrete\" + aFiles[nX][1]
	lRetor	:= CpyT2S(cFile, "\XMLTemp\" )
	
	// Testa a gravação. Se houver falha, passa para o próximo
	If !lRetor
		AAdd(_aResDet,{aFiles[nX][1],"","",0,"1"})
		U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + "  " + "  " + "1")
		Loop
	EndIf
	
	cXML := ""

	oFile := FWFileReader():New("\XMLTemp\" + aFiles[nX][1])
	if (oFile:Open())
		while (oFile:hasLine())
			cXML += oFile:GetLine() 
			Conout(cXML)
		end
		oFile:Close()
	endif

	//Nao processa conhecimentos de transporte
	If !("</CTE>" $ Upper(cXML))
		//FErase(cStartPath+cFile)
		cError:= "XML não é referente a CT-e"
		lProces := .F.
		Loop
	EndIf	

	cXMLOri := cXML
	// Gera o objeto com as informações do XML
	//oXml	:= XmlParserFile("\XMLTemp\" + aFiles[nX][1], "_", @cError, @cWarning )
	oXml := XmlParser( cXML, "_", @cError, @cWarning )

	// Se houver falha na criação, passa para o próximo
	If (oXml == NIL )
		AAdd(_aResDet,{aFiles[nX][1],"","",0,"2"})
		U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + "  " + "  Import: " + DtoC(MsDate()) + "  2")
		Loop
	EndIf
	
	//If XmlChildEx(oXml,"_CTEPROC") ////XmlChildEx(oXml,"_CTEPROC")
	oCT         := oXml:_CTEPROC:_CTE
	oEmitente   := oCT:_INFCTE:_EMIT
	oIdent      := oCT:_INFCTE:_IDE
	oDestino    := oCT:_INFCTE:_Dest
	oTotal      := oCT:_INFCTE:_VPrest
	oAutoriz    := oXml:_CTEPROC:_PROTCTE
	oImp 		:= XmlChildEx(oCT:_INFCTE:_IMP, "_ICMS")
	nBaseICM	:= 0
	nCredIcm	:= 0
	nPICM		:= 0  
	cCSTICM		:= ""
	_nVlUnit	:= Val(oTotal:_VTPREST:TEXT)  
	_cUfOrig    := ""
	_cMunOrig   := ""
	_cUfDest    := ""
	_cMunDest   := ""

    //F1_UFORITR F1_MUORITR F1_UFDESTR F1_MUDESTR //Formata2(RetCodEst(SA1->A1_EST)+SA1->A1_COD_MUN) ) 
    If SF1->(FieldPos("F1_UFORITR")) > 0  .And. SF1->(FieldPos("F1_MUORITR")) > 0 .And. SF1->(FieldPos("F1_UFDESTR")) > 0 .And. SF1->(FieldPos("F1_MUDESTR")) > 0 
		_cUfOrig    := RetEstS(SUBSTR(oIdent:_CMUNENV:TEXT,1,2))//"" //RetEstS(_cCod)
		_cMunOrig   := SUBSTR(oIdent:_CMUNENV:TEXT,3,5)//""
		_cUfDest    := RetEstS(SUBSTR(oIdent:_CMUNFIM:TEXT,1,2))//""
		_cMunDest   := SUBSTR(oIdent:_CMUNFIM:TEXT,3,5)//""
    EndIf
    
	If oImp != NIL                                
		//lImp := .T.
		oICMS00		:= XmlChildEx(oImp, "_ICMS00")
		oICMS45		:= XmlChildEx(oImp, "_ICMS45")
		//oICMS60		:= XmlChildEx(oImp, "_ICMS60")
		//oICMS90		:= XmlChildEx(oImp, "_ICMS90")
		//oICMSSN		:= XmlChildEx(oImp, "_ICMSSN")
		If oICMS00 != NIL                                
			cCSTICM	 := Val(oICMS00:_CST:TEXT)
			nBaseICM := Val(oICMS00:_VBC:TEXT)
			nCredIcm := Val(oICMS00:_VICMS:TEXT)
			nPICM	 := Val(oICMS00:_PICMS:TEXT) 
			cTes 	 := MV_PAR01
		EndIf
		If oICMS45 != NIL                                
			cCSTICM	 := Val(oICMS45:_CST:TEXT)
			cTes 	 := MV_PAR02
		EndIf
	EndIf
	
	iF Empty(cTes)
		cTes := MV_PAR01
	EndIf
	_CnpjEmit := oEmitente:_CNPJ:Text
	_aEmitent := BuscaEmit(_CnpjEmit)
	
	_cCdFor := _aEmitent[1]//GetAdvFVal("SA2","A2_COD",xFilial("SA2") + oEmitente:_CNPJ:Text,3,"",.T.)
	_cLojaF := _aEmitent[2]//GetAdvFVal("SA2","A2_LOJA",xFilial("SA2") + oEmitente:_CNPJ:Text,3,"",.T.)
	//_cNForn := _aEmitent[3]//GetAdvFVal("SA2","A2_NOME",xFilial("SA2") + oEmitente:_CNPJ:Text,3)
	_cNumCTe:= StrZero(Val(oIdent:_NCT:Text),9)
	_cEmissa:= SubStr(oIdent:_DHEMI:TEXT,9,2) + "/" + SubStr(oIdent:_DHEMI:TEXT,6,2) + "/" + SubStr(oIdent:_DHEMI:TEXT,1,4)
	//    _cChavNFE:= SubStr(oCT:_INFCTE:_ID:Text,4,40)
	_cChavNFE   := oAutoriz:_INFPROT:_chCTe:TEXT
	
	// Procura a série e acrescenta espaços necessários, pois no XML não conta os espaços
	// e a série precisa ter 3 caracteres para busca no SF1
	_cSerCTe:= oIdent:_SERIE:Text + Space(3 - Len(oIdent:_SERIE:Text))
	
	// Se não encontrar o fornecedor, passa para o próximo xml
	If Empty(_cCdFor) .or. Empty(_cLojaF)
		AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"3"})
		U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  3")
		Loop
	EndIf
	
	// Se encontrar o CTE já incluído, passa para o próximo xml
	_aArSF1 := GetArea()
	dbSelectArea("SF1")
	dbSetOrder(1)
	If DbSeek(xFilial("SF1") + _cNumCTe + _cSerCTe + _cCdFor + _cLojaF)
		AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"4"})
		U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  4")
		If SF1->(FieldPos("F1_UFORITR")) > 0  .And. SF1->(FieldPos("F1_MUORITR")) > 0 .And. SF1->(FieldPos("F1_UFDESTR")) > 0 .And. SF1->(FieldPos("F1_MUDESTR")) > 0 
			If !Empty(_cUfOrig+_cMunOrig+_cUfDest+_cMunDest)
				If RecLock("SF1",.F.)
					If Empty(SF1->F1_UFORITR) .Or. SF1->F1_UFORITR <> _cUfOrig 
						SF1->F1_UFORITR := _cUfOrig 
					EndIf
					If Empty(SF1->F1_MUORITR) .Or. SF1->F1_MUORITR <> _cMunOrig
						SF1->F1_MUORITR	:= _cMunOrig
					EndIf	
					If Empty(SF1->F1_UFDESTR) .Or. SF1->F1_UFDESTR <> _cUfDest
						SF1->F1_UFDESTR	:= _cUfDest 
					EndIf	
				    If Empty(SF1->F1_MUDESTR) .Or. SF1->F1_MUDESTR <> _cMunDest
					    SF1->F1_MUDESTR := _cMunDest
					EndIf    
					If Empty(SF1->F1_CHVNFE) .Or. SF1->F1_CHVNFE <> _cChavNFE
						SF1->F1_CHVNFE := _cChavNFE
					EndIf
					MsUnlock()
			    EndIf
			EndIf    
		EndIf    
		Loop
	Else
		FGRNF(nX)
	EndIf
	RestArea(_aArSF1)
	If !_lEnd
		nX := Len(aFiles)
		Aviso(cTitulo,"Processo cancelado pelo usuario",{"OK"},2,"Cancelado pelo usuario.")
	EndIf 
Next nX

// Após o processamento, emite o relatório de conferência
U_RConfCTE(_aResDet,MV_PAR03)

Return

Static Function FGRNF(nX)
Private aCabs  := {}
Private aItens := {}

// Cabeçalho do documento de entrada
aadd(aCabs,{"F1_TIPO"	,"N" })
aadd(aCabs,{"F1_FORMUL"	,"N" })
aadd(aCabs,{"F1_DOC"	,_cNumCTe })
aadd(aCabs,{"F1_SERIE"	,_cSerCTe })
aadd(aCabs,{"F1_EMISSAO",CtoD(_cEmissa) })
aadd(aCabs,{"F1_FORNECE",_cCdFor })
aadd(aCabs,{"F1_LOJA"	,_cLojaF })
aadd(aCabs,{"F1_ESPECIE","CTE" })
aadd(aCabs,{"F1_COND"	,MV_PAR06 })
aadd(aCabs,{"F1_CHVNFE"	,_cChavNFE })
aadd(aCabs,{"F1_TPCTE"	,"N" })

If !Empty(_cUfOrig+_cMunOrig+_cUfDest+_cMunDest)
	aadd(aCabs,{"F1_UFORITR",_cUfOrig })
    aadd(aCabs,{"F1_MUORITR",_cMunOrig })
    aadd(aCabs,{"F1_UFDESTR",_cUfDest })
    aadd(aCabs,{"F1_MUDESTR",_cMunDest })
    //Formata2(RetCodEst(SA1->A1_EST)+SA1->A1_COD_MUN) ) 
EndIf                           

//aCabs := FWVetByDic( aCabs, "SF1" )

aadd(aCabs,{"E2_VENCTO"	,MV_PAR03 })
aadd(aCabs,{"E2_NATUREZ",MV_PAR04 })

// Não atualizou o SE2 pelo execauto
// Para corrigir, após a inclusão, o título é alterado
//aadd(aCab,{"E2_VENCTO"	,_dDtVenc})
//aadd(aCab,{"E2_VENCREA" , DataValida(_dDtVenc)})

// Itens do documento de entrada  aItem[1][2][2] := MV_PAR05

aAdd(aItens, {})
aAdd(aItens[Len(aItens)], { "D1_FILIAL"	,xFilial('SD1')                     , Nil})
aAdd(aItens[Len(aItens)], { "D1_ITEM"  	,StrZero(Len(aItens),4)    			, Nil})
aAdd(aItens[Len(aItens)], { "D1_COD"   	,MV_PAR05  							, Nil})
aAdd(aItens[Len(aItens)], { "D1_QUANT" 	,1									, Nil})
aAdd(aItens[Len(aItens)], { "D1_VUNIT" ,_nVlUnit							, Nil})
aAdd(aItens[Len(aItens)], { "D1_TOTAL" ,_nVlUnit							, Nil})
If !Empty(cTes) //.and. nPICM > 0
	aAdd(aItens[Len(aItens)], { "D1_TES"   ,cTes							, Nil})   
	If nPICM > 0
		aAdd(aItens[Len(aItens)], { "D1_PICM" ,nPICM							, Nil})
	EndIf	
EndIf	

//aItens := FWVetByDic( aItens, "SD1" )

lMSErroAuto := .F.
//lMSHelpAuto := .T.

Begin Transaction

If Empty(cTes)//Sem TES                          
	MSExecAuto({|x,y,z| MATA140(x,y,z)}, aCabs, aItens, 3)
Else
	//lInclui := inclui
	//inclui  := .t.
	//nAnt    := MAFISSAVE()
	//MAFISEND()

	MSExecAuto({|x,y,z| MATA103(x,y,z)}, aCabs, aItens, 3) 
	//MAFISRESTORE(nAnt)
	//inclui := lInclui

EndIf

//MSExecAuto({|x,y,z|MATA103(x,y,z)},aCAB, aITEM,3,NIL)

Pergunte(_cPerg,.F.)

If lMsErroAuto
	MostraErro()
	AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"5"})
	U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  5")
	DisarmTransaction()
Else
	// Ajusta a data de vencimento, pois não foi possível pela execauto
	If !Empty(cTes)
		If SF1->(FieldPos("F1_UFORITR")) > 0  .And. SF1->(FieldPos("F1_MUORITR")) > 0 .And. SF1->(FieldPos("F1_UFDESTR")) > 0 .And. SF1->(FieldPos("F1_MUDESTR")) > 0 
			If !Empty(_cUfOrig+_cMunOrig+_cUfDest+_cMunDest)
				If RecLock("SF1",.F.)
					If Empty(SF1->F1_UFORITR) .Or. SF1->F1_UFORITR <> _cUfOrig 
						SF1->F1_UFORITR := _cUfOrig 
					EndIf
					If Empty(SF1->F1_MUORITR) .Or. SF1->F1_MUORITR <> _cMunOrig
						SF1->F1_MUORITR	:= _cMunOrig
					EndIf	
					If Empty(SF1->F1_UFDESTR) .Or. SF1->F1_UFDESTR <> _cUfDest
						SF1->F1_UFDESTR	:= _cUfDest 
					EndIf	
				    If Empty(SF1->F1_MUDESTR) .Or. SF1->F1_MUDESTR <> _cMunDest
					    SF1->F1_MUDESTR := _cMunDest
					EndIf    
					If Empty(SF1->F1_CHVNFE) .Or. SF1->F1_CHVNFE <> _cChavNFE
						SF1->F1_CHVNFE := _cChavNFE
					EndIf
					MsUnlock()
			    EndIf
			EndIf    
		EndIf    
		_aArSE2	:= GetArea()
		dbSelectArea("SE2")
		dbSetOrder(6)
		If DbSeek(xFilial("SE2") + _cCdFor + _cLojaF + _cSerCTe + _cNumCTe) 
			If MV_PAR03 > SE2->E2_VENCTO 
				If RecLock("SE2",.F.)
					SE2->E2_VENCTO	:= MV_PAR03
					SE2->E2_VENCREA	:= DataValida(MV_PAR03)
					MsUnlock()
				EndIf
			EndIf	
		EndIf
		RestArea(_aArSE2)
	EndIf
	
	_cPastCN   := "\XmlImportado\CTE\" + _CnpjEmit//oEmitente:_CNPJ:Text
	
	// Cria uma pasta para cada CNPJ
	If !EXISTDIR(_cPastCN)
		nRet	:= MakeDir(_cPastCN)
	Else
		nRet	:= 0
	EndIf
	
	// Se não for possível criar a pasta destino, passa para o próximo
	If nRet != 0
		AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"6"})
		U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  6")
		DisarmTransaction()//Return
	Else
		
		// Pasta destino padrão
		_cPastaU	:= _cPastCN + "\"
		
		// Salva o arquivo na pasta final
		lRetor      := CpyT2S( cFile , _cPastaU )
		
		// Testa a gravação. Se houver falha, passa para o próximo
		If !lRetor
			AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"7"})
			U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  7")
			DisarmTransaction()//Return
		EndIf
	EndIf
	
	AAdd(_aResDet,{aFiles[nX][1],_cNumCTe,_cEmissa,_nVlUnit,"0"})
	U_EditTxt(_cNomeLog,aFiles[nX][1] + "  " + _cNumCTe + "  Emissao: " + _cEmissa + "  " + Transform(_nVlUnit,"@E 999,999.99") + "  Import: " + DtoC(Date()) + "  0")
	
	// Apaga arquivos processados corretamente
	FErase(cFile)
	FErase("\XMLTemp\" + aFiles[nX][1])
	
	
Endif

End Transaction

IncProc("Processando... " + AllTrim(Str(nX)) + " de " + AllTrim(Str(Len(aFiles))) + CHR(13) + _cChavNFE)

Return

Static Function BuscaEmit(_CnpjEmit)
Local aRet := {"","",""}
Local aArea := GetArea()
Local lAchou := .F.

DbSelectArea("SA2")
DbGotop()
DbSetOrder(3)
If DbSeek(xFilial("SA2")+_CnpjEmit)
	While SA2->(!Eof()) .And. SA2->A2_CGC == _CnpjEmit .And.  !lAchou
		If SA2->A2_MSBLQL <> '1'
			lAchou := .T.
			aRet[1] := SA2->A2_COD
			aRet[2] := SA2->A2_LOJA
			aRet[3] := SA2->A2_NOME
		EndIf
		SA2->(DbSkip())
	End
EndIf

RestArea(aArea)
Return(aRet)

User Function EditTxt(_cArq,_cInfo) //_cArq: Nome do arquivo ja com extensao //_cInfo: Informacao a ser gravada

Local _nHdl

If File(_cArq)
	_nHdl = fopen(_cArq,1)
Else
	_nHdl = fcreate(_cArq,0)
Endif
fseek (_nHdl,0,2)  // Encontra final do arquivo
fwrite(_nHdl,_cInfo+chr(13)+chr(10))
fclose(_nHdl)

Return(.T.)

Static Function RetEstS(_cCod)

Local aUF := {}
Local _cRet:= ""
aadd(aUF,{"RO","11"})
aadd(aUF,{"AC","12"})
aadd(aUF,{"AM","13"})
aadd(aUF,{"RR","14"})
aadd(aUF,{"PA","15"})
aadd(aUF,{"AP","16"})
aadd(aUF,{"TO","17"})
aadd(aUF,{"MA","21"})
aadd(aUF,{"PI","22"})
aadd(aUF,{"CE","23"})
aadd(aUF,{"RN","24"})
aadd(aUF,{"PB","25"})
aadd(aUF,{"PE","26"})
aadd(aUF,{"AL","27"})
aadd(aUF,{"MG","31"})
aadd(aUF,{"ES","32"})
aadd(aUF,{"RJ","33"})
aadd(aUF,{"SP","35"})
aadd(aUF,{"PR","41"})
aadd(aUF,{"SC","42"})
aadd(aUF,{"RS","43"})
aadd(aUF,{"MS","50"})
aadd(aUF,{"MT","51"})
aadd(aUF,{"GO","52"})
aadd(aUF,{"DF","53"})
aadd(aUF,{"SE","28"})
aadd(aUF,{"BA","29"})
aadd(aUF,{"EX","99"})
                 
_cRet := aUF[aScan(aUF,{|x| x[2] == Alltrim(_cCod)})][01]

Return(_cRet)
