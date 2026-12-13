#INCLUDE "Totvs.ch"
#INCLUDE "TOPConn.ch"
#include "TbiConn.ch"
#include "TbiCode.ch"
#Include "Xmlxfun.ch"
#Include "Colors.ch"

#DEFINE CSISTEMA " BJ Software - Gestão de XML "
#DEFINE CVERATU  " Versão 1.9  - Compilação: 15/01/2018 "
#DEFINE CCONTATO " Contato: contato@bjsoft.com.br "
#DEFINE CSITE    " www.bjsoft.com.br/xml "

#DEFINE ENTER Chr(13)+Chr(10)

//ÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ// 
//                        Low Intensity colors 
//ÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ// 
//#define CLR_BLACK             0               // RGB(   0,   0,   0 ) 
//#define CLR_BLUE        8388608               // RGB(   0,   0, 128 ) 
//#define CLR_GREEN         32768               // RGB(   0, 128,   0 ) 
//#define CLR_CYAN        8421376               // RGB(   0, 128, 128 ) 
//#define CLR_RED             128               // RGB( 128,   0,   0 ) 
//#define CLR_MAGENTA     8388736               // RGB( 128,   0, 128 ) 
//#define CLR_BROWN         32896               // RGB( 128, 128,   0 ) 
//#define CLR_HGRAY      12632256               // RGB( 192, 192, 192 ) 
//#define CLR_LIGHTGRAY CLR_HGRAY 

//ÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ// 
//                      High Intensity Colors 
//ÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ// 

//#define CLR_GRAY        8421504               // RGB( 128, 128, 128 ) 
//#define CLR_HBLUE      16711680               // RGB(   0,   0, 255 ) 
//#define CLR_HGREEN        65280               // RGB(   0, 255,   0 ) 
//#define CLR_HCYAN      16776960               // RGB(   0, 255, 255 ) 
//#define CLR_HRED            255               // RGB( 255,   0,   0 ) 
//#define CLR_HMAGENTA   16711935               // RGB( 255,   0, 255 ) 
//#define CLR_YELLOW        65535               // RGB( 255, 255,   0 ) 
//#define CLR_WHITE      16777215               // RGB( 255, 255, 255 ) 

/*
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³COMMI010  ºAutor  ³Ricardo P Sotomayor º Data ³  01/27/15   º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±³Descri‡ao ³ Esse arquivo contém funçoes responsáveis pelo 			  º±±
±±³          ³ funcionamento da opção de importação de XML de Nota Fiscal º±±
±±³          ³ Eletronica. Baseado no Fonte do Sr Paulo Bindo de 30/01/12 º±±
±±º          ³                                                            º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDesc.     ³ Funçoes importaçao de XML Nota Fiscal SEFAZ                º±±
±±º          ³ Modelo 55                                        		  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±º          ³ LayOut 2.00 - OK                                 		  º±±
±±º          ³ LayOut 3.10 - OK                           			      º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±º          ³ Modelo 57                                        		  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±º          ³ Modelo CT-e - Ref e Compras de serviços de Frete(Despesa)  º±±
±±º          ³ Testes		                                       		  º±±
±±º          ³ Modelo CT-e - Ref a C.de Estoque(Custo)(Não implementado)  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±º          ³ Ajuste de XFilial por: Marcelo Vinholi					  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ BJ - Software                                              º±±
±±ÈÍÍÍÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¼±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
*/

User Function COMMI010()
	Private cParRot     := "COMMI010"
	Private cIniFile	:= GetADV97()
	Private lDemo		:= .F.
	Private nMaxReg     := 50
	Private _lVisual    := .f.
//nf-e
	Private cStartPath 	:= ""
	Private cStartLido	:= ""
	Private c2StartPath	:= ""
	Private c3StartPath	:= ""
	Private cStartError	:= ""

//cte
	Private cStrtPthcte	:= ""
	Private cStrtLdocte	:= ""
	Private c2StrPthcte	:= ""
	Private c3StrPthcte	:= ""
	Private cStrErrocte	:= ""

	Private cCadastro   := "Importação de XML"
	Private cFilPrd		:= ""
	Private cFilAtua	:= ""
	Private _lUsaTSS    := .F.
	Private cMarca     	:= GetMark()
	Private nTipoFlt    := 1
	Private _nMarc		:= 0
	Private cCgcEmp		:= If(!Empty(SM0->M0_CGC),SM0->M0_CGC,"19654062000145")

	Private _cFilSA5	:= xFilial("SA5")
	Private _cFilSB1	:= xFilial("SB1")
	Private _cFilSC7	:= xFilial("SC7")
	Private _cFilSDS	:= xFilial("SDS")
	Private _cFilSDT	:= xFilial("SDT")

	If TamSX3("DT_QUANT")[1] <> TamSX3("D1_QUANT")[1] .or. TamSX3("DT_QUANT")[2] <> TamSX3("D1_QUANT")[2]
		Aviso("Atenção","Os campos DT_QUANT e D1_QUANT tem tamanho diferente. Para utilizar esta rotina ajuste o tamanho",{"Voltar"})
		Return
	EndIf

	If TamSX3("DT_VUNIT")[1] <> TamSX3("D1_VUNIT")[1] .or. TamSX3("DT_VUNIT")[2] <> TamSX3("D1_VUNIT")[2]
		Aviso("Atenção","Os campos DT_VUNIT e D1_VUNIT tem tamanho diferente. Para utilizar esta rotina ajuste o tamanho",{"Voltar"})
		Return
	EndIf

	dbSelectArea("SM0")
	AjustaAMB()//Prepara Ambiente

	//U_CMXMLX1(cParRot)
	//U_CMXMLX6()

	_lUsaTSS	:= SuperGetMv( "MV_CMXML13" , .F. , "N" ,  ) == "S" //GetMV("MV_CMXML13") == "S"

	If lDemo
		Aviso("Aviso","Versão de Demonstração limitada a "+Alltrim(Str(nMaxReg))+" Registros.",{"OK"},2,cCadastro)
	EndIf

	If SDSFILTRO(.f.,.t.)//Pergunte(cParRot,.T.,"")
		MsgRun(("Aguarde..."+Space(1)+"Criando Interface"),"Aguarde...",{|| SDSBROWSE() } )
	EndIf
	Pergunte("MTA140",.F.)

	DbSelectArea("SDS")
	Set Filter To

Return Nil

/*
//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ0¿
//³Monta tela de manutenção de arquivos³
//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ0Ù
*/

Static Function SDSBROWSE()
	//Local nlCont        := 0
	Local __x			:= 0
	Local _cCMXML20 	:= SuperGetMv( "MV_CMXML20" , .F. , "" ,  )
	Private cInfo	 	:= ""
	Private aCores      := {}
	Private _aListSDS	:= {}
	Private _OdlgImp	:= NIL
	Private opBtVis     := NIL
	Private opBtImp     := NIL
	Private opBtPed     := NIL
	Private lAvGrl		:= .T.
	Private lInverte  	:= .f.
	Private cIdEnt 		:= Iif(_lUsaTSS,U_COMXGETID(),"")
	Private lWeb		:= .f.
	Private oGet01
	Private cFiltro		:= ""
	//Private nSelecao    := _nMarc
	Private bMark		:= {|| CursorWait(),COMXMLMARK(cMarca,1,lInverte),CursorArrow(),oGet01:oBrowse:Refresh()}
	Private bMarkAll	:= {|| MsAguarde({|| CursorWait(),COMXMLMARK(cMarca,2,lInverte),CursorArrow()}),oGet01:oBrowse:Refresh()}
	Private bUnMarkAll	:= {|| MsAguarde({|| CursorWait(),COMXMLMARK(cMarca,3,lInverte),CursorArrow()}),oGet01:oBrowse:Refresh()}
	Private bInverte	:= {|| MsAguarde({|| CursorWait(),COMXMLMARK(cMarca,4,lInverte),CursorArrow()}),oGet01:oBrowse:Refresh()}
	Private bRefhesh    := {|| MsAguarde({|| oGet01:oBrowse:Refresh()},cCadastro,"Atualizando...",.t.) }
	Private bVisual		:= {|| CursorWait(),SDSMANUT("SDS",0,2," - Visualisar"),CursorArrow(),oGet01:oBrowse:Refresh()}
	Private lFim		:= .f.

	CursorArrow()
	CursorWait()
	aCoors := FWGetDialogSize(oMainWnd)
	aBtRdp := {}

	AAdd(aBtRdp,{"BMPVISUAL"	,{|| SDSMANUT("SDS",0,2," - Visualisar")} 		,"Visualisar","Vis."})   //"ANALITICO"

	//If !_lVisual
	//If U_VerAcess(1)
		AAdd(aBtRdp,{"BMPINCLUIR"	,{|| SDSMANUT("SDS",0,3," - Gerar Pre Nota")} 	,"Gerar Pre Nota","Gerar."})
	//EndIf

	//If U_VerAcess(2)
		AAdd(aBtRdp,{"EDITABLE"		,{|| SDSMANUT("SDS",0,4," - Editar")} 			,"Editar","Edit."})
	//Endif

	//If U_VerAcess(3)
		AAdd(aBtRdp,{"BMPDEL" 		,{|| SDSMANUT("SDS",0,5," - Excluir")} 			,"Excluir","Excl."})//"EXCLUIR"
	//Endif
	//EndIf
	AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })
	AAdd(aBtRdp,{"BMPUSER"		,{|| U_COMXEMIT("SA2")},"Vis. Dados Fornecedor","Forn."})

	//If U_VerAcess(4)
		AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })
		AAdd(aBtRdp,{"CLIPS"		,{|| SDSXML()} ,"Xml","Xml"})
	//Endif
	AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })

	If _lUsaTSS
		//If U_VerAcess(5)
			AAdd(aBtRdp,{"ANALITICO" 	,{|| MsAguarde({|| U_COMXCHV()},cCadastro,"Consultando Status NF-e",.t.)} ,"Consulta NF-e","Cons. NF-e"})
		//EndIf
	EndIf
	//If !_lVisual
	//If U_VerAcess(6)
		AAdd(aBtRdp,{"S4WB005N.PNG"		,{|| SDSIMP(.F.,.F.,.T.)}	,"Importação em Lote","Imp. Lote"})//SDSIMP(lJob,lWeb,lLote)
	//EndIf

	//If U_VerAcess(7)
		AAdd(aBtRdp,{"SDURECALL"		,{|| SDSIMP(.F.,.F.,.F.)} ,"Importação Manual","Imp. Man" })//SDSIMP(lJob,lWeb,lLote)
	//EndIf
	//EndIf
	AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })
	Aadd(aBtRdp,{"ENGRENAGEM"	,{|| U_COMXCFG("CMXML")} , "Parametros","Param."})
	AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })

	SetKey( VK_F5 , bRefhesh)
	SetKey( VK_F6 , bVisual)

	If _cCMXML20 == "I" //GetMV("MV_CMXML20") == "I"
		aAdd( aBtRdp,{"CHECKED"		,bMarkAll	,	OemToAnsi( "Marca todos"    ),"M. Todos"})
		aAdd( aBtRdp,{"UNCHECKED"	,bUnMarkAll	,	OemToAnsi( "Desmarca todos" ),"D. Todos"})
		aAdd( aBtRdp,{"PENDENTE"	,bInverte	,	OemToAnsi( "Inverte todos"  ),"Invert." })

		AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })
	EndIf

	AAdd(aBtRdp,{"FILTRO" 		,{|| SDSFILTRO(.t.,.f.)  } ,"Filtrar","Filt."})
	AAdd(aBtRdp,{"PESQUISA"   	,{|| DbSelectArea("SDS"),AxPesqui()}, "Pesquisar","Pesq." })

	If _cCMXML20 == "I" //GetMV("MV_CMXML20") == "I"
		AAdd(aBtRdp,{"RELOAD.PNG"	,{|| bRefhesh } ,"Atualizar","Atual." })
	EndIf

	AAdd(aBtRdp,{"PMSCOLOR"		,{|| U_SDSLegenda("1")} ,"Legenda","Leg."})
	AAdd(aBtRdp,{"ESPACO"  		,{|| }, "" })
	AAdd(aBtRdp,{"FINAL" 		,{|| _OdlgImp:End()} ,"Sair","Sair"})

	aCores := U_SDSLegenda("2")

	DEFINE MSDIALOG _OdlgImp TITLE OemToAnsi("Nf-e Disponíveis" )  FROM aCoors[1],aCoors[2] TO aCoors[3],aCoors[4]  OF oMainWnd /*COLOR "W+/W" STYLE nOR(WS_VISIBLE,WS_POPUP)*/ PIXEL

	_OdlgImp:lMaximized := .T.
	oArea := FWLayer():New()
	oArea:Init(_OdlgImp,  .F., .T. )

	If oArea == Nil
		Return Nil
	EndIf


	SET MESSAGE OF _OdlgImp COLORS 0, 14215660
	TMsgItem():New(_OdlgImp:oMsgBar,CCONTATO,33,,,,.T.,{|| })
	TMsgItem():New(_OdlgImp:oMsgBar,"",33,,,,.T.,{|| })
	TMsgItem():New(_OdlgImp:oMsgBar,CSISTEMA,33,,,,.T.,{|| Aviso(cCadastro,CSISTEMA +" "+ CCONTATO+" "+CSITE,{"Ok"}) })
	TMsgItem():New(_OdlgImp:oMsgBar,CVERATU ,33,,,,.T.,{||})
	TMsgItem():New(_OdlgImp:oMsgBar," "+Dtoc(dDatabase)+" ",33,,,,.T.,{||})
	TMsgItem():New(_OdlgImp:oMsgBar," "+cUserName+" ",33,,,,.T.,{||})

	oArea:addLine( 'LBRW', 100, .T. )
	oArea:addCollumn('CBRW',100,.T.,'LBRW')
	oArea:addWindow('CBRW','BROWSER',"Listagem",100,.F.,.F.,{|| },'LBRW',{||  })
	oCentro := oArea:getWinPanel('CBRW','BROWSER','LBRW')

	oButtonBar := FWButtonBar():new()
	oButtonBar:Init(oCentro,015,015,CONTROL_ALIGN_TOP,.F.,.T.)

	For __x:= 1 to Len(aBtRdp)
		If _cCMXML20 == "I" //GetMV("MV_CMXML20") == "I"
			oButtonBar:addBtnImage( aBtRdp[__x][1] ,aBtRdp[__x][3] ,aBtRdp[__x][2] , , .T., CONTROL_ALIGN_LEFT)
		Else
			If aBtRdp[__x][1] # "ESPACO"
				oButtonBar:addBtnText(  aBtRdp[__x][4], aBtRdp[__x][3] ,aBtRdp[__x][2] , ,    , CONTROL_ALIGN_LEFT)
			EndIf
		EndIf
	Next

	aCampos := SDSLIST()

	oGet01:= MsSelect():New("SDS"	, "DS_OK" ,""	   , aCampos ,@lInverte,@cMarca ,{125,005,240,485},			 ,			 ,@oCentro,			 ,aCores)

	oGet01:bMark := bMark
	oGet01:bAval := bInverte
	oGet01:oBrowse:bAllMark := bInverte
	oGet01:oBrowse:bLDblClick := bMark
	oGet01:oBrowse:nAt   := 1
	oGet01:oBrowse:REFRESH()
	oGet01:oBrowse:Align:= CONTROL_ALIGN_ALLCLIENT
	//oGet01:oBrowse:BCHANGE := {|| SDSINFO() }
	//oGet01:oBrowse:oFont := TFont():New ("Arial", 05, 18)
	CursorArrow()

	ACTIVATE MSDIALOG _OdlgImp CENTERED

	Set key VK_F5  To
	Set key VK_F6  To
Return NIL


/*
//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
//³Realiza a importacao manual do arquivo selecionado pelo usuario  ³
//³utilizando a rotina automatica de importacao da NF-e	            ³
//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
*/

Static Function SDSIMP(lJob,lWeb,lLote)
	Local cDir   := ""
	Local cFile  := ""
	Local aItens := {}
	Local cPathR := ""
	//Local lRet   := .f.
	//Local _lDemo := U_COMXDMO(nMaxReg)

	If lDemo
		If U_COMXDMO(nMaxReg)
			Aviso("Atenção","Limite de Registro da versão demosntração alcançado. Operação Permitida",{"Voltar"})
			Return
		EndIf
	EndIf

	If lLote
		cDir  := cGetFile( "Arquivo XML|*.xml","XML File",1,"C:\", .T., GETF_LOCALHARD+GETF_RETDIRECTORY, .T., .f. )
		If !Empty(cDir)
			cPathR:= cDir
			aItens:= Directory(cDir+"*.xml")
		EndIf
	Else
		cDir  := cGetFile("Arquivo XML|*.xml","XML File",1,"C:\",.T.,GETF_LOCALHARD,.T.,.T.)
		If !Empty(cDir)
			cFile := cDir
			While At("\",cFile) > 0
				cFile := Substr(cFile,At("\",cFile)+1)
			End
			cDir  := Substr(cDir,1,At(cFile,cDir)-1)
			cPathR:= cDir
			aItens:= {{cFile}}
		EndIf
	EndIf

	If Len(aItens) > 0
		Processa({|lEnd| SDSPROC(aItens,lJob,lWeb,lLote,cPathR)})//SDSPROC(cFile,lJob,lWeb,lLote,cPathR)
	Else
		Aviso("Atenção","Diretorio informado não contem arquivos XML",{"Voltar"})
	EndIf
	oGet01:oBrowse:Refresh()
Return( Nil )

Static Function  SDSPROC(aItens,lJob,lWeb,lLote,cPathR)
	Local nRegs  := Len(aItens)
	Local _nAtual:= 1
	Local lRet   := .F.
	Local cDir   := cPathR
	Local cXML 	 := ""
	Local _x     := 0
	Local _cCMXML28  := SuperGetMv( "MV_CMXML28" , .F. , "N" ,  )
	Default lJob := .F.
	Default lWeb := .F.
	Default lLote:= .F.
	Default cPathR:= ""

	ProcRegua(nRegs)

	For _x:= 1 To nRegs
		_nAtual:= _x
		lRet  := .F.
		cFile := aItens[_x][1]
		While At("\",cFile) > 0
			cFile := Substr(cFile,At("\",cFile)+1)
		End
		cPathR := cDir+cFile
		//cXML  := MemoRead(cPathR)
		cXML := ""
		oFile := FWFileReader():New(cPathR)
		if (oFile:Open())
			while (oFile:hasLine())
				cXML += oFile:GetLine()
				Conout(cXML)
			end
			oFile:Close()
		endif

		IncProc("Importando XML. Aguarde ... "+Iif(nRegs==0,"",AllTrim(Str(_nAtual))+" de "+AllTrim(Str(nRegs))))//+AllTrim(Str(_nAtual))+" de "+AllTrim(Str(nRegs))

		cXMLOri := cXML
		cXML 	:= U_COMXRSC(cXML)	//remove caracteres especiais não aceitos pelo encode

		If Empty(cXML)
			cXML := cXMLOri
		EndIf

		If "</CTE>" $ Upper(cXML)
			If _cCMXML28 == "S" // GetMv("MV_CMXML28")=="S"
				If !":\" $ cPathR //-- Arquivo do servidor
					Copy File &(cPathR) TO &(cStrtPthcte +cFile)
				Else //-- Arquivo do client
					CpyT2S(cPathR,cStrtPthcte)
				EndIf
			Else
				If !lJob .And. !lLote
					Aviso("Atenção","Importação de CTE desligada, verifique os paramentros(MV_CMXML28).",{"Voltar"})
				EndIf
			EndIf
			//cXML 	:= MemoRead(cStrtPthcte +cFile)
		Else
			If !":\" $ cPathR //-- Arquivo do servidor
				Copy File &(cPathR) TO &(cStartPath +cFile)
			Else //-- Arquivo do client
				CpyT2S(cPathR,cStartPath)
			EndIf
			//cXML 	:= MemoRead(cStartPath +cFile)
		EndIf


		If "</CTE>" $ Upper(cXML)
			//cPerFret

			//MsAguarde({|| lRet   := U_ReadXML(cFile,lJob,lWeb,lLote,cPathR)},"Aguarde","Importando dados do arquivo XML...",.F.)
			If _cCMXML28 == "S" //GetMv("MV_CMXML28")=="S"
				lRet   := U_COMXCTE(cFile,lJob,lWeb,lLote,cPathR,_x==1)
			EndIf
		Else
			//-- Chama funcao de import  ReadXML(cFile,lJob,lWeb,lLote,cPathR)
			//MsAguarde({|| lRet   := U_ReadXML(cFile,lJob,lWeb,lLote,cPathR)},"Aguarde","Importando dados do arquivo XML...",.F.)
			lRet   := U_ReadXML(cFile,lJob,lWeb,lLote,cPathR)
		EndIf

		If lRet
			If MsErase(cPathR)
				//__CopyFile(cArqTXT,cNomNovArq)
				FErase(cPathR)
			EndIf
		EndIf

	Next

Return

/*
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³SDSMANUT  ºAutor  ³Ricardo P Sotomayor º Data ³  01/16/15   º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDesc.     ³ Manuteção de  SDS e SDT para importação de XML             º±±
±±º          ³                                                            º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ AP                                                         º±±
±±ÈÍÍÍÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¼±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
*/

Static Function SDSMANUT(cAlias,nReg,nOpc,cTitulo,lLote)  //oGet01 //(2 = Visualização ,3 = Gera NFe ,4 = Alteração,5 = Exclusão, 6 = Automatico)

	Local aArea 	 := GetArea()
	Local aAreaSDS 	 := SDS->(GetArea())
	Local aAreaSDT 	 := SDT->(GetArea())
	//Local llRet 	 := .F.
	//Local nPosDesc	 := 0
	//Local nPosProd	 := 0
	//Local cDescProd	 := ""
	Local aCoors  	 := FWGetDialogSize(oMainWnd)
	Local lOk		 := .F.
	Local lAuto 	 := .F.
	Local lPGera	 := SuperGetMv( "MV_CMXML15" , .F. , "" ,  )  == "P" //GetMv("MV_CMXML15") == "P"
	Local nAviso	 := 1
	Local cCombo	 := ""
	Local oCombo

	Local alAdvSz    := MsAdvSize(,.F.,400)
	Local olFont     := TFont ():New(,,-11,.T.,.F.,5,.T.,5,.F.,.F.)
	//Local olFont2    := TFont ():New(,,-11,.T.,.T.,5,.T.,5,.F.,.F.)
	//Local clPicture  := "@E 999,999,999.99"
	Local aCpoSX3    := {}
	Local aButtons	 := {}
	Local _Mensagem  := ""
	Local _nOpcao    := 0
	Local aDS_STATUS := {}
	Local alFld	 := {}
	Local _x1, nx
	Local _cCMXML22 := SuperGetMv( "MV_CMXML22" , .F. , "" ,  )
	//Local _cASx3  := GetNextAlias()
	//Local cFilter //:= _cASx3 + "->"+"X3_ARQUIVO"+" == "+"'SE2'"
	Private aYesFields := {}
	Private OdlgSDS
	Private aHeaderSDT:= {}
	Private aColsSDT := {}
	Private aCpoEnch := {}
	Private cCpoRdp	 := ""
	Private cFiltro  := ""
	Private oBrw
	Private lSelecao := .F.
	Private lPedDoc  := .F.
	Private lZebra 	 := .T.
	Private _lListOk := .T.
	Default lLote    := .F.

	cTitulo := Iif(cTitulo==nil,cCadastro,cTitulo)
	nOpc	:= Iif(nOpc == nil,0,nOpc)


	If lDemo
		If nOpc <> 2
			If U_COMXDMO(nMaxReg)
				Aviso("Atenção","Limite de Registro da versão demosntração alcançado. Operação Permitida",{"Voltar"})
				Return
			EndIf
		EndIf
	EndIf

	lAuto := nOpc == 6

	If SDS->(Eof()) .And. SDS->(Bof())
		Aviso("Atenção","Sem Itens para executar esta opção. ",{"Voltar"})
		Return
	EndIf

	If nOpc != 2 .AND. SDS->DS_STATUS == "P" .And. !lAuto

		Aviso("Atenção","Documento fiscal já gerado. Opção não permitida",{"Voltar"})
		Return

	EndIf

	If nOpc == 3  .or. nOpc == 5
		_Mensagem:= cCadastro+cTitulo
		If _nMarc > 0
			_nOpcao  := 2 //Aviso("Atenção"+cTitulo,_Mensagem,{"Corrente","Seleção","Fechar"})
		Else
			_nOpcao  := 1
		EndIf
		lSelecao := _nOpcao == 2
		If _nOpcao == 3
			Return
		EndIf
	EndIf

	cTitulo := Iif(cTitulo==nil,cCadastro,cCadastro+cTitulo)

	//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	//³ POSICIONA A TABELA SDS / CARREGA VARIAVEIS DE MEMORIA   ³
	//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	dbSelectArea("SDS")
	RegToMemory("SDS",.F.)

	aCpoEnch:={}
	aAlterEnch:= {}
	cCpoRdp	:= "DS_STATUS|DS_USERIMP|DS_DATAIMP|DS_ARQUIVO|DS_HORAIMP|DS_CHAVENF|DS_NOMEFOR"
	cCpoAlt := "" //"DS_FORNEC|DS_LOJA"

	//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	//³ CAMPOS USADOS PARA ENCHOICE   ³
	//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ

	aCpoSX3 := 	FWSX3Util():GetAllFields( "SDS", .F. ) 
	For nX := 1 To Len(aCpoSX3)
		If X3USADO(aCpoSX3[nX]) .And.cNivel>= getSx3Cache(aCpoSX3[nX], "X3_NIVEL") .and. !AllTrim(aCpoSX3[nX]) $(cCpoRdp)
			Aadd(aCpoEnch,AllTrim(aCpoSX3[nX]))
			If AllTrim(aCpoSX3[nX]) $(cCpoAlt)
				Aadd(aAlterEnch,AllTrim(aCpoSX3[nX]))
			EndIf
		Endif
	Next nX	
	//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	//³ Montagem do aHeader e aCols                           ³
	//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	//³FillGetDados( nOpcx, cAlias, nOrder, cSeekKey, bSeekWhile, uSeekFor, aNoFields, aYesFields, lOnlyYes,       ³
	//³				  cQuery, bMountFile, lInclui )                                                                ³
	//³nOpcx		- Opcao (2 = Visualização ,3 = Inclusão,4 = Alteração,5 = Exclusão).                           ³
	//³cAlias		- Alias da tabela referente aos itens                                                          ³
	//³nOrder		- Ordem do SINDEX                                                                              ³
	//³cSeekKey		- Chave de pesquisa                                                                            ³
	//³bSeekWhile	- Loop na tabela cAlias                                                                        ³
	//³uSeekFor		- Valida cada registro da tabela cAlias (retornar .T. para considerar e .F. para desconsiderar ³
	//³				  o registro)                                                                                  ³
	//³aNoFields	- Array com nome dos campos que serao excluidos na montagem do aHeader                         ³
	//³aYesFields	- Array com nome dos campos que serao incluidos na montagem do aHeader                         ³
	//³lOnlyYes		- Flag indicando se considera somente os campos declarados no aYesFields + campos do usuario   ³
	//³cQuery		- Query para filtro da tabela cAlias (se for TOP e cQuery estiver preenchido, desconsidera     ³
	//³	           parametros cSeekKey e bSeekWhiele)                                                              ³
	//³bMountFile	- Preenchimento do aCols pelo usuario (aHeader e aCols ja estarao criados)                     ³
	//³lInclui		- Se inclusao passar .T. para qua aCols seja incializada com 1 linha em branco                 ³
	//³aHeaderAux	-                                                                                              ³
	//³aColsAux		-                                                                                              ³
	//³bAfterCols	- Bloco executado apos inclusao de cada linha no aCols                                         ³
	//³bBeforeCols	- Bloco executado antes da inclusao de cada linha no aCols                                     ³
	//³bAfterHeader -                                                                                              ³
	//³cAliasQry	- Alias para a Query                                                                           ³
	//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	//aYesFields 	:= {"DT_ITEM","DT_COD","DT_DESC","DT_PRODFOR","DT_DESCFOR","DT_QUANT","DT_VUNIT","DT_TOTAL","DT_VALFRE","DT_SEGURO","DT_DESPESA","DT_VALDESC"}
	aAlterGDa 	:= {"DT_COD"}

	aAdd(aYesFields,"DT_ITEM")
	aAdd(aYesFields,"DT_COD")
	aAdd(aYesFields,"DT_PRODFOR")
	aAdd(aYesFields,"DT_DESC")
	aAdd(aYesFields,"DT_DESCFOR")
	If SDT->(FieldPos("DT_POSIPI")) > 0
		aAdd(aYesFields,"DT_POSIPI")
	EndIf
	If SDT->(FieldPos("DT_XPOSIPI")) > 0
		aAdd(aYesFields,"DT_XPOSIPI")
	EndIf
	If SDT->(FieldPos("DT_CFOP")) > 0
		aAdd(aYesFields,"DT_CFOP")
	EndIF
	If SDT->(FieldPos("DT_XCFOP")) > 0
		aAdd(aYesFields,"DT_XCFOP")
	EndIf

	If SDT->(FieldPos("DT_UM")) > 0
		aAdd(aYesFields,"DT_UM")
	EndIf
	
	aAdd(aYesFields,"DT_QUANT")
	
	If SDT->(FieldPos("DT_XUM")) > 0
		aAdd(aYesFields,"DT_XUM")
		aAdd(aAlterGDa,"DT_UM")
		If SDT->(FieldPos("DT_SEGUM")) > 0
			aAdd(aYesFields,"DT_SEGUM")
			aAdd(aAlterGDa,"DT_SEGUM")
		EndIf
		If SDT->(FieldPos("DT_QTSEGUM")) > 0
			aAdd(aYesFields,"DT_QTSEGUM")
			aAdd(aAlterGDa,"DT_QTSEGUM")
		EndIf
		If SDT->(FieldPos("DT_XQUANT")) > 0
			aAdd(aYesFields,"DT_XQUANT")
		EndIf
	EndIf

	aAdd(aYesFields,"DT_VUNIT")
	aAdd(aAlterGDa,"DT_VUNIT")
	aAdd(aYesFields,"DT_TOTAL")
	aAdd(aAlterGDa,"DT_TOTAL")
	aAdd(aYesFields,"DT_VALFRE")
	aAdd(aYesFields,"DT_SEGURO")
	aAdd(aYesFields,"DT_DESPESA")
	aAdd(aYesFields,"DT_VALDESC")

//aAlterGDa 	:= {"DT_COD"}

	If SDT->(FieldPos("DT_PEDIDO")) > 0
		aAdd(aAlterGDa,"DT_PEDIDO")
		aAdd(aAlterGDa,"DT_ITEMPC")
		aAdd(aYesFields,"DT_PEDIDO")
		aAdd(aYesFields,"DT_ITEMPC")
	EndIf
	If SDT->(FieldPos("DT_NFORI")) > 0
		aAdd(aAlterGDa,"DT_NFORI")
		aAdd(aAlterGDa,"DT_SERIORI")
		aAdd(aAlterGDa,"DT_ITEMORI")
		aAdd(aYesFields,"DT_NFORI")
		aAdd(aYesFields,"DT_SERIORI")
		aAdd(aYesFields,"DT_ITEMORI")
	EndIf

	If nOpc == 3 .Or. nOpc == 4  //(2 = Visualização ,3 = Gera NFe ,4 = Alteração,5 = Exclusão)
		If _cCMXML22 == "S" //GetMv("MV_CMXML22") == "S"
			If GDFieldPos("DT_PEDIDO",aHeaderSDT) > 0
				AADD( aButtons, {"PEDIDO", {|| ProcPCxNFe(SDS->DS_FORNEC,SDS->DS_LOJA,SDS->DS_DOC,SDS->DS_SERIE,SDS->DS_TIPO,lPedDoc := .F.),}, IIF(SDS->DS_TIPO == "N","Pedido de Compra Item","Nota Original"),IIF(SDS->DS_TIPO == "N","Pedido de Compra Item","Nota Original")}) //Pedido de Compra Item#Nota Original
				If SDS->DS_TIPO == "N" .And. SDS->(FieldPos("DS_VALMERC")) > 0
					AADD( aButtons, {"SOLICITA", {|| ProcPCxNFe(SDS->DS_FORNEC,SDS->DS_LOJA,SDS->DS_DOC,SDS->DS_SERIE,SDS->DS_TIPO,lPedDoc := .T.),},"Pedido de Doc","Pedido de Doc"}) //Pedido de Doc
				EndIf
			EndIf
		EndIf
		nOpcx := 4
	Else
		nOpcx := 2
	EndIf

	If _lUsaTSS
		//If U_VerAcess(5)
			AAdd( aButtons, {"ANALITICO" 	, {|| U_COMXCHV()}	,"Consulta NF-e","Cons. NF-e"})
		//EndIf
	EndIf
	//If U_VerAcess(4)
		AAdd( aButtons, {"CLIPS" 	, {|| SDSXML(1)}	,"Exportar XML","Exp. XML"})
	//EndIf

	If  !lSelecao
		cSeek  		:= _cFilSDS+SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE)
		bWhile 		:= {|| _cFilSDT+SDT->(DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE) }

		FillGetDados(nOpcx,"SDT",1,cSeek,bWhile,/*uSeekFor*/,/*aNoFields*/,aYesFields,/*lOnlyYes*/,/*cQuery*/,/*bMontCols*/,.F.,aHeaderSDT/*aHeaderAux*/,aColsSDT/*aColsAux*/,,/*bBeforeCols*/,/*bAfterHeader*/,/*cAliasQry*/)

		If nOpc == 3 .Or. nOpc == 4  //(2 = Visualização ,3 = Gera NFe ,4 = Alteração,5 = Exclusão)
			If _cCMXML22 == "S" //GetMv("MV_CMXML22") == "S"
				If GDFieldPos("DT_PEDIDO",aHeaderSDT) > 0
					AADD( aButtons, {"PEDIDO", {|| ProcPCxNFe(SDS->DS_FORNEC,SDS->DS_LOJA,SDS->DS_DOC,SDS->DS_SERIE,SDS->DS_TIPO,lPedDoc := .F.),}, IIF(SDS->DS_TIPO == "N","Pedido de Compra Item","Nota Original"),IIF(SDS->DS_TIPO == "N","Pedido de Compra Item","Nota Original")}) //Pedido de Compra Item#Nota Original
					If SDS->DS_TIPO == "N" .And. SDS->(FieldPos("DS_VALMERC")) > 0
						AADD( aButtons, {"SOLICITA", {|| ProcPCxNFe(SDS->DS_FORNEC,SDS->DS_LOJA,SDS->DS_DOC,SDS->DS_SERIE,SDS->DS_TIPO,lPedDoc := .T.),},"Pedido de Doc","Pedido de Doc"}) //Pedido de Doc
					EndIf
				EndIf
			EndIf
		EndIf

		For _x1 := 1 To Len(aColsSDT)
			_cCodPro := aColsSDT[_x1][ASCAN(aHeaderSDT,{|x|x[2] = "DT_COD"})]
			_cDesPro := aColsSDT[_x1][ASCAN(aHeaderSDT,{|x|x[2] = "DT_DESC"})]
			If Empty(_cDesPro) .and. !Empty(_cCodPro)
				aColsSDT[_x1][ASCAN(aHeaderSDT,{|x|x[2] = "DT_DESC"})] := Posicione("SB1",1,_cFilSB1+_cCodPro,"B1_DESC")
			EndIf
			If !Empty(_cCodPro)
				If SDT->(FieldPos("DT_POSIPI")) > 0
					If !Empty(_cCodPro)
						aColsSDT[_x1][ASCAN(aHeaderSDT,{|x|x[2] = "DT_POSIPI"})] := Posicione("SB1",1,_cFilSB1+_cCodPro,"B1_POSIPI")
					EndIf	
				EndIf
			EndIf	
		Next

		If !lAuto
			lNovo := .t.
			RegToMemory("SDS",.F.)
			alRNfe 	   := GetRodape(SDS->DS_FORNEC,SDS->DS_LOJA,SDS->DS_DOC,SDS->DS_SERIE,"SDS")//SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE)
			//clGStatus  := SDSLegenda("3",SDS->DS_STATUS) //COMSTAUS(alRNfe[1])// IIf( Empty(Upper(alRNfe[1])),"LIBERADO PARA PRE-NOTA","PROCESSADA")

			DEFINE MSDIALOG OdlgSDS TITLE cTitulo FROM aCoors[1],aCoors[2] TO aCoors[3],aCoors[4]  PIXEL
			OdlgSDS:lMaximized := .T.

			oPanelH := tPanel():New(0,0,"",OdlgSDS,,,,,,0,0)

			oPanelE := tPanel():New(0,0,"",oPanelH,,,,,,0,100)//110 Cabecalho
			oPanelG := tPanel():New(0,0,"",oPanelH,,,,,,0,250)// Itens
			oPanelF := tPanel():New(0,0,"",oPanelH,,,,,,0,100)//080 Totais
			If nOpc == 3 .Or. nOpc == 4
				oPanelI := tPanel():New(0,0,"",oPanelH,,,,,,0,20)
			EndIf

			oPanelH:Align := CONTROL_ALIGN_ALLCLIENT

			oPanelE:Align := CONTROL_ALIGN_TOP
			oPanelF:Align := CONTROL_ALIGN_BOTTOM
			If nOpc == 3 .Or. nOpc == 4
				oPanelI:Align := CONTROL_ALIGN_BOTTOM //Legendas
			EndIf
			oPanelG:Align := CONTROL_ALIGN_ALLCLIENT

			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// ³ Monta enchoice    ³
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			olEnch := MsMGet():New("SDS",("SDS")->(Recno()),nOpc,/*aCRA*/	,/*cLetras*/,/*cTexto*/	,aCpoEnch	,{000,000,400,600}	,;
				aAlterEnch,1/*nModelo*/,/*nColMens*/,/*cMensagem*/, /*cTudoOk*/	,oPanelE	,/*lF3*/,.T.		,/*lColumn*/,;
		/*caTela*/	,/*lNoFolder*/	,/*lProperty*/	,/*aField*/	,/*aFolder*/,/*lCreate*/,/*lNoMDIStretch*/,/*cTela*/)
				olEnch:oBox:Align:= CONTROL_ALIGN_ALLCLIENT

			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// ³ Monta Itens          ³
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ

			If nOpc == 3 .Or. nOpc == 4
				nStyle   := GD_UPDATE
			Else
				nStyle	 := 0
			EndIf

			oBrw := MsNewGetDados():New(84,05,150,350,nStyle,;
				"U_SDSLinOk()","AllwaysTrue()","DT_ITEM",aAlterGDa,,999,"AllwaysTrue()","",;
				"",oPanelG,aHeaderSDT,aColsSDT)
		/*
		oBrw := MsNewGetDados():New(nSuperior,nEsquerda,nInferior,nDireita, nStyle,;
		cLinOk,cTudoOk,cIniCpos,aAlterGDa,nFreeze,nMax,cFieldOk, cSuperDel,;
		cDelOk, oDLG, aHeader, aCols)
		*/

			oBrw:oBrowse:Align := CONTROL_ALIGN_ALLCLIENT
			If nOpc == 3 .Or. nOpc == 4
				oBrw:oBrowse:lUseDefaultColors := .F.
				oBrw:oBrowse:SetBlkBackColor({|| GETDCLR(oBrw:aCols,oBrw:nAt,oBrw:aHeader,SDS->DS_FORNEC,SDS->DS_LOJA,lZebra,@_lListOk)}) //,
				If _lListOk
					oBrw:oBrowse:lUseDefaultColors := .T.
				EndIf
			Else
				oBrw:oBrowse:lUseDefaultColors := .T.
			EndIf

			_nWidth  := 120
			_nHeight := 010
			If nOpc == 3 .Or. nOpc == 4
				oTFont := TFont():New('Courier new',,16,.T.)
				oPanel01:= tPanel():New(02,002,"Produto Não Encontrado",oPanelI,oTFont,.T.,,CLR_BLACK,CLR_HRED,_nWidth,_nHeight)
				//oPanel01:Align := CONTROL_ALIGN_LEFT

				oPanel02:= tPanel():New(02,124,"Sem Relação com Fornecedor",oPanelI,oTFont,.T.,,CLR_BLACK,CLR_YELLOW,_nWidth,_nHeight)
				//oPanel02:Align := CONTROL_ALIGN_CENTER

				oPanel03:= tPanel():New(02,246,"Produto Bloqueado"	,oPanelI,oTFont,.T.,,CLR_BLACK,CLR_HGRAY,_nWidth,_nHeight)
				//oPanel03:Align := CONTROL_ALIGN_RIGHT
			EndIf

			alFld := {}
			alFld := {"Totais","Informações DANFE","Dados NF-e"}
			If SDS->(FieldPos("DS_VALMERC")) > 0
				alFld := {"Totais","Informações DANFE","Dados NF-e","Dados da Importação","Dados da Geração","Ocorrência"}
				//olFld := TFolder():New(0,0,{"Totais","Informações DANFE","Dados NF-e","Dados da Importação","Dados da Geração","Ocorrência"},{},oPanelF,,,,.T.,.F.,0,0) //#"Ocorrência"
				//Else
				//alFld := {"Totais","Informações DANFE","Dados NF-e"}
				//olFld := TFolder():New(0,0,{"Totais","Informações DANFE","Dados NF-e"},{},oPanelF,,,,.T.,.F.,0,0)
			EndIf
			If SDS->(FieldPos("DS_OBSNF")) > 0
				AaDd(alFld,"Inf. Complementares")
			EndIf

			olFld := TFolder():New(0,0,alFld,{},oPanelF,,,,.T.,.F.,0,0)
			olFld:Align := CONTROL_ALIGN_ALLCLIENT
			//Repetido para resolver erro de Lib.
			alFld := {}
			alFld := {"Totais","Informações DANFE","Dados NF-e"}
			If SDS->(FieldPos("DS_VALMERC")) > 0
				alFld := {"Totais","Informações DANFE","Dados NF-e","Dados da Importação","Dados da Geração","Ocorrência"}
				//olFld := TFolder():New(0,0,{"Totais","Informações DANFE","Dados NF-e","Dados da Importação","Dados da Geração","Ocorrência"},{},oPanelF,,,,.T.,.F.,0,0) //#"Ocorrência"
				//Else
				//alFld := {"Totais","Informações DANFE","Dados NF-e"}
				//olFld := TFolder():New(0,0,{"Totais","Informações DANFE","Dados NF-e"},{},oPanelF,,,,.T.,.F.,0,0)
			EndIf
			If SDS->(FieldPos("DS_OBSNF")) > 0
				AaDd(alFld,"Inf. Complementares")
			EndIf

			If SDS->(FieldPos("DS_VALMERC")) > 0
				// Totais
				@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Valor Mercadoria" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Mercadoria
				TGet():New((alAdvSz[1]+08),(alAdvSz[2]+050),{|u| If(PCount()>0,alRNfe[11]:=u,alRNfe[11])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[11]")

				@(alAdvSz[1]+027),(alAdvSz[2]+5) Say "Valor Frete" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Frete
				TGet():New((alAdvSz[1]+25),(alAdvSz[2]+050),{|u| If(PCount()>0,alRNfe[13]:=u,alRNfe[13])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[13]")

				@(alAdvSz[1]+044),(alAdvSz[2]+5) Say "Valor Descontos" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Descontos
				TGet():New((alAdvSz[1]+42),(alAdvSz[2]+050),{|u| If(PCount()>0,alRNfe[15]:=u,alRNfe[15])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[15]")

				@(alAdvSz[1]+010),(alAdvSz[2]+250) Say "Valor Seguro" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Seguro
				TGet():New((alAdvSz[1]+08),(alAdvSz[2]+310),{|u| If(PCount()>0,alRNfe[14]:=u,alRNfe[14])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[14]")

				@(alAdvSz[1]+027),(alAdvSz[2]+250) Say "Valor Despesas" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Despesas
				TGet():New((alAdvSz[1]+25),(alAdvSz[2]+310),{|u| If(PCount()>0,alRNfe[12]:=u,alRNfe[12])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[12]")

				@(alAdvSz[1]+049),(alAdvSz[2]+250) Say "Valor Bruto" Font olFont Pixel Of olFld:aDialogs[1]  //Valor Bruto
				TGet():New((alAdvSz[1]+48),(alAdvSz[2]+310),{|u| If(PCount()>0,alRNfe[16]:=u,alRNfe[16])}, olFld:aDialogs[1] ,60,10,"@E 999,999,999.99",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[16]")

				//Dados da DANFE
				@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Cod.Transp" Font olFont Pixel Of olFld:aDialogs[2]  //Cod.Transp
				TGet():New((alAdvSz[1]+08),(alAdvSz[2]+040),{|u| If(PCount()>0,alRNfe[18]:=u,alRNfe[18])}, olFld:aDialogs[2] ,35,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[18]")

				//Dados da DANFE
				@(alAdvSz[1]+010),(alAdvSz[2]+450) Say "Tipo do Frete" Font olFont Pixel Of olFld:aDialogs[2]  //Tipo do Frete
				If  AllTrim(alRNfe[30]) == "C"
					cCombo := "C-CIF"
				ElseIf AllTrim(alRNfe[30]) == "F"
					cCombo := "F-FOB"
				ElseIf AllTrim(alRNfe[30]) == "T"
					cCombo := "F-Por Conta Terceiros"
				ElseIf AllTrim(alRNfe[30]) == "S"
					cCombo := "S-Sem Frete"
				EndIf

				oCombo:= TComboBox():New((alAdvSz[1]+08),(alAdvSz[2]+490),{|u|if(PCount()>0,alRNfe[30]:=u,alRNfe[30])},{cCombo},085,20,olFld:aDialogs[2],,,,,,.T.,,,,,,,,,"alRNfe[30]")
				oCombo:BWHEN := {||.F.}

				@(alAdvSz[1]+25),(alAdvSz[2]+5) Say "Placa" Font olFont Pixel Of olFld:aDialogs[2]  //Placa
				TGet():New((alAdvSz[1]+22),(alAdvSz[2]+040),{|u| If(PCount()>0,alRNfe[29]:=u,alRNfe[29])}, olFld:aDialogs[2] ,35,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[29]")

				@(alAdvSz[1]+41),(alAdvSz[2]+5) Say "Peso Liquido" Font olFont Pixel Of olFld:aDialogs[2]  //Peso Liquido
				TGet():New((alAdvSz[1]+37),(alAdvSz[2]+040),{|u| If(PCount()>0,alRNfe[20]:=u,alRNfe[20])}, olFld:aDialogs[2] ,50,10,"@E 999,999.9999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[20]")

				@(alAdvSz[1]+057),(alAdvSz[2]+5) Say "Peso Bruto" Font olFont Pixel Of olFld:aDialogs[2]  //Peso Bruto
				TGet():New((alAdvSz[1]+53),(alAdvSz[2]+040),{|u| If(PCount()>0,alRNfe[19]:=u,alRNfe[19])}, olFld:aDialogs[2] ,50,10,"@E 999,999.9999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[19]")

				@(alAdvSz[1]+011),(alAdvSz[2]+200) Say "Especie1" Font olFont Pixel Of olFld:aDialogs[2]  //Especie1
				TGet():New((alAdvSz[1]+08),(alAdvSz[2]+230),{|u| If(PCount()>0,alRNfe[21]:=u,alRNfe[21])}, olFld:aDialogs[2] ,55,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[21]")

				@(alAdvSz[1]+024),(alAdvSz[2]+200) Say "Especie2" Font olFont Pixel Of olFld:aDialogs[2]  //Especie2
				TGet():New((alAdvSz[1]+22),(alAdvSz[2]+230),{|u| If(PCount()>0,alRNfe[22]:=u,alRNfe[22])}, olFld:aDialogs[2] ,55,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[22]")

				@(alAdvSz[1]+038),(alAdvSz[2]+200) Say "Especie3" Font olFont Pixel Of olFld:aDialogs[2]  //Especie3
				TGet():New((alAdvSz[1]+36),(alAdvSz[2]+230),{|u| If(PCount()>0,alRNfe[23]:=u,alRNfe[23])}, olFld:aDialogs[2] ,55,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[23]")

				@(alAdvSz[1]+052),(alAdvSz[2]+200) Say "Especie4" Font olFont Pixel Of olFld:aDialogs[2]  //Especie4
				TGet():New((alAdvSz[1]+50),(alAdvSz[2]+230),{|u| If(PCount()>0,alRNfe[24]:=u,alRNfe[24])}, olFld:aDialogs[2] ,55,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[24]")

				@(alAdvSz[1]+011),(alAdvSz[2]+300) Say "Volume 1" Font olFont Pixel Of olFld:aDialogs[2]  //Volume 1
				TGet():New((alAdvSz[1]+08),(alAdvSz[2]+330),{|u| If(PCount()>0,alRNfe[25]:=u,alRNfe[25])}, olFld:aDialogs[2] ,55,10,"@E 999999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[25]")

				@(alAdvSz[1]+024),(alAdvSz[2]+300) Say "Volume 2" Font olFont Pixel Of olFld:aDialogs[2]  //Volume 2
				TGet():New((alAdvSz[1]+22),(alAdvSz[2]+330),{|u| If(PCount()>0,alRNfe[26]:=u,alRNfe[26])}, olFld:aDialogs[2] ,55,10,"@E 999999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[26]")

				@(alAdvSz[1]+038),(alAdvSz[2]+300) Say "Volume 3" Font olFont Pixel Of olFld:aDialogs[2]  //Volume 3
				TGet():New((alAdvSz[1]+36),(alAdvSz[2]+330),{|u| If(PCount()>0,alRNfe[27]:=u,alRNfe[27])}, olFld:aDialogs[2] ,55,10,"@E 999999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[27]")

				@(alAdvSz[1]+052),(alAdvSz[2]+300) Say "Volume 4" Font olFont Pixel Of olFld:aDialogs[2]  //Volume 4
				TGet():New((alAdvSz[1]+50),(alAdvSz[2]+330),{|u| If(PCount()>0,alRNfe[28]:=u,alRNfe[28])}, olFld:aDialogs[2] ,55,10,"@E 999999",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[28]")

				@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Log de Ocorrencia" Font olFont Pixel Of olFld:aDialogs[6]  //Log de Ocorrencia
				oTMultiGet := TMultiget():New((alAdvSz[1]+08),(alAdvSz[2]+060),{|u| if(Pcount()>0, alRNfe[17]:=u,alRNfe[17])}, olFld:aDialogs[6],340,55,,,,,,.T.,,,,,,.T.)
				oTMultiget:EnableVScroll( .T. )
			EndIf

			// Chave NF-e
			@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Chave NF-e " Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1])
			TGet():New((alAdvSz[1]+08),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[6]:=u,alRNfe[6])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]),170,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[6]")

			// Status
			aDS_STATUS := U_SDSLegenda("3",SDS->DS_STATUS)
			//cDS_STSIMG := aDS_STATUS[1]
			//cDS_STATUS := aDS_STATUS[2]

			@(alAdvSz[1]+025),(alAdvSz[2]+005) Say "Status" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1])
			//@(alAdvSz[1]+023),(alAdvSz[2]+030) Say aDS_STATUS[2] Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1])
			TGet():New(  (alAdvSz[1]+23),(alAdvSz[2]+060),{| | aDS_STATUS[2]},IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]) 						 ,160,10,"@!",,0,,,.F.,,.T.,,.F.,,.F.,.F.,,.F.,.F.,,aDS_STATUS[2],,,, )
			@(alAdvSz[1]+025),(alAdvSz[2]+050) BITMAP NAME aDS_STATUS[1] SIZE 8,8 NOBORDER Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]) PIXEL
			//TGet():New((alAdvSz[1]+23),(alAdvSz[2]+050),{|u| if(PCount()>0,clGStatus:=u,clGStatus)}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]),170,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"clGStatus")

			// Arquivo
			@(alAdvSz[1]+040),(alAdvSz[2]+5) Say "Arquivo" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1])
			TGet():New((alAdvSz[1]+38),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[2]:=u,alRNfe[2])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]),170,10,"@!",,,,,,,.T.,,,,,,,.T.,,,"alRNfe[2]")
			// Versao
			@(alAdvSz[1]+010),(alAdvSz[2]+280) Say "Versao" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1])
			TGet():New((alAdvSz[1]+08),(alAdvSz[2]+310),{|u| if(PCount()>0,alRNfe[7]:=u,alRNfe[7])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[3],olFld:aDialogs[1]),70,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[7]")

			// Usuario
			@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Usuario" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2])
			TGet():New((alAdvSz[1]+08),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[3]:=u,alRNfe[3])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2]), 100,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[3]")
			// Data
			@(alAdvSz[1]+025),(alAdvSz[2]+5) Say "Data" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2])
			TGet():New((alAdvSz[1]+23),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[4]:=u,alRNfe[4])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2]) ,50,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[4]")
			// Hora
			@(alAdvSz[1]+040),(alAdvSz[2]+5) Say "Hora" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2])
			TGet():New((alAdvSz[1]+38),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[5]:=u,alRNfe[5])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[4],olFld:aDialogs[2]) ,50,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[5]")

			// Usuario
			@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Usuario" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3])
			TGet():New((alAdvSz[1]+08),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[8]:=u,alRNfe[8])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3]) ,100,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[8]")
			// Data
			@(alAdvSz[1]+025),(alAdvSz[2]+5) Say "Data" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3])
			TGet():New((alAdvSz[1]+23),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[9]:=u,alRNfe[9])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3]) ,50,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[9]")
			// Hora
			@(alAdvSz[1]+040),(alAdvSz[2]+5) Say "Hora" Font olFont Pixel Of IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3])
			TGet():New((alAdvSz[1]+38),(alAdvSz[2]+050),{|u| if(PCount()>0,alRNfe[10]:=u,alRNfe[10])}, IIf(SDS->(FieldPos("DS_VALMERC")) > 0,olFld:aDialogs[5],olFld:aDialogs[3]) ,50,10,,,,,,,,.T.,,,,,,,.T.,,,"alRNfe[10]")

			If SDS->(FieldPos("DS_XOBSNF")) > 0
				@(alAdvSz[1]+010),(alAdvSz[2]+5) Say "Inf. Compl." Font olFont Pixel Of olFld:aDialogs[len(alFld)]
				oTMultiGet1 := TMultiget():New((alAdvSz[1]+08),(alAdvSz[2]+060),{|u| if(Pcount()>0, alRNfe[31]:=u,alRNfe[31])}, olFld:aDialogs[len(alFld)],340,55,,,,,,.T.,,,,,,.T.)
				oTMultiget1:EnableVScroll( .T. )
			EndIf
			ACTIVATE DIALOG OdlgSDS ON INIT(EnchoiceBar(OdlgSDS,  {|| lOk:= .T. ,OdlgSDS:End() } , {|| lOk:= .F. ,OdlgSDS:End() },  , aButtons )) CENTERED

			If nOpc <> 2
				If lOk
					SDTGRAVA(nOpc,.f.,.f.)
				EndIf
			EndIf
		Else

			If lPGera .and. !lLote
				nAviso := Aviso("Atenção","Documento Importado sem erros. Deseja gerar a Pré Nota?",{"Sim","Não"})
			EndIf

			If nAviso == 1
				SDTGRAVA(nOpc,lLote,.f.)
			EndIf

		EndIF
	Else
		Processa({|lEnd| SDTGRVLT(nOpc) })//SDSPROC(cFile,lJob,lWeb,lLote,cPathR)
	EndIf

	RestArea(aAreaSDT)
	RestArea(aAreaSDS)
	RestArea(aArea)
	oGet01:oBrowse:REFRESH()
Return

Static Function GETDCLR(aCols,nLinha,aHeader,cForn,cLoja,lZebra,_lListOk) // controla as cores da linha
	Local nCor1    := CLR_HRED //Produto não encontrado
	Local nCor2    := CLR_CYAN //Azul
	Local nCor3    := CLR_WHITE //Branco
	Local nCor4    := CLR_YELLOW //Produto encontrado Sem relacionamento
	Local nCor5    := CLR_HGRAY  //Bloqueado
	Local nPosSB1 := aScan(aHeader,{|x| Alltrim(x[2]) == "DT_COD"})
	Local nPosSDT := aScan(aHeader,{|x| Alltrim(x[2]) == "DT_PRODFOR"})
//Local nUsado   := Len(aHeader)+1 
	Local nRet     := nCor3
	Local cProdSB1 := CriaVar("B1_COD")
	Local cProdSDT := CriaVar("DT_PRODFOR")
	Local cProdBsc := CriaVar("B1_COD")
	Local lSB1     := .F.
	Local lSA5	   := .F.
	Local aAreaB1  := SB1->(GetArea())
	Local aAreaB5  := SB5->(GetArea())
	Local lBlock   := .F.
	Local _x
	Default lZebra   := .T.

	cProdSB1 := Alltrim(aCols[nLinha][nPosSB1])
	cProdSDT := Alltrim(aCols[nLinha][nPosSDT])

	cProdBsc := Iif(Empty(cProdSB1),cProdSDT,cProdSB1)

	If _lListOk
		For _x:= 1 To Len(aCols)
			If Empty(Alltrim(aCols[_x][nPosSB1]))
				_lListOk := .F.
				_x:= Len(aCols)
			EndIf
		Next
	EndIf

	If !Empty(cProdBsc)

		DbSelectArea("SB1")
		DbSetOrder(1)
		//DbGoTop()
		If DbSeek(_cFilSB1+cProdBsc)
			lSB1 := .T.
			If SB1->(FieldPos("B1_MSBLQL")) > 0
				If SB1->B1_MSBLQL == '1'
					lBlock := .T.
					If _lListOk
						_lListOk:=.F.
					EndIf
				EndIf
			EndIf
		Else
			lSB1 := .F.
			If _lListOk
				_lListOk:=.F.
			EndIf
		EndIf
		If lSB1
			DbSelectArea("SA5")
			DbSetOrder(1)//A5_FILIAL+A5_FORNECE+A5_LOJA+A5_PRODUTO
			//DbGoTop()
			If DbSeek(_cFilSA5+cForn+cLoja+Alltrim(cProdBsc))
				lSA5   := .T.
			Else
				lSA5   := .F.
				If _lListOk
					_lListOk:=.F.
				Endif
			EndIf
		EndIf
	EndIf
	If !_lListOk
		If lBlock
			nRet := nCor5
			lZebra := .F.
		ElseIf Empty(cProdBsc)
			nRet := nCor1
			lZebra := .F.
		ElseIf Empty(cProdSB1)
			nRet := nCor4
			lZebra := .F.
		Elseif lSB1 .And. !lSA5 .AND. !Empty(cProdSB1)
			nRet := nCor4
			lZebra := .F.
		Elseif !lZebra
			nRet := nCor3
		EndIf
	Else
		If mod(nLinha,2) == 0 .and. lZebra//.AND. !Empty(cProdBsc) //lSB1 .And. lSA5 .And.
			nRet := nCor2
		ElseIf mod(nLinha,2) <> 0 .and. lZebra//.AND. !Empty(cProdBsc) //lSB1 .And. lSA5 .And.
			nRet := nCor3
		EndIf
	EndIf
	RestArea(aAreaB1)
	RestArea(aAreaB5)
Return nRet

Static Function SDTGRVLT(nOpc)
	Local aArea 	 := GetArea()
	Local aAreaSDS 	 := SDS->(GetArea())
	Local aAreaSDT 	 := SDT->(GetArea())
	Local cMsg := ""
	If nOpc == 5 //5 = Exclusão
		cMsg := "Aguarde Excluindo Documentos ..."
		If Aviso("Atenção","Confirma a Exclusão dos documentos marcados?",{"Sim","Não"})== 2
			RestArea(aAreaSDT)
			RestArea(aAreaSDS)
			RestArea(aArea)
			Return
		EndIf
	ElseIf nOpc == 3 // 3 = Gera NFe
		cMsg := "Aguarde Gerando Pré Documento de Entrada ..."
	Else
		RestArea(aAreaSDT)
		RestArea(aAreaSDS)
		RestArea(aArea)
		Return
	EndIf

	ProcRegua(0)

	DbSelectArea("SDS")
//DbGotop()
	While SDS->(!Eof())
		If SDS->DS_OK == cMarca .And. SDS->DS_STATUS <> "P"//.And. Empty(SDS->DS_STATUS)
			IncProc(cMsg)
			aHeaderSDT:= {}
			aColsSDT  := {}
			RegToMemory("SDS",.F.)
			cSeek  		:= _cFilSDS+SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE)
			bWhile 		:= {|| _cFilSDT+SDT->(DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE) }
			FillGetDados(nOpcx,"SDT",1,cSeek,bWhile,/*uSeekFor*/,/*aNoFields*/,aYesFields,/*lOnlyYes*/,/*cQuery*/,/*bMontCols*/,.F.,aHeaderSDT/*aHeaderAux*/,aColsSDT/*aColsAux*/,,/*bBeforeCols*/,/*bAfterHeader*/,/*cAliasQry*/)
			SDTGRAVA(nOpc,.t.,.t.)
		EndIf
		SDS->(DbSkip())
	End
	RestArea(aAreaSDT)
	RestArea(aAreaSDS)
	RestArea(aArea)
Return

User Function SDSLinOk(o)

	//Local nx
	Local lRet := .T.
	Local aColsAt := aClone(oBrw:aCols)
	Local aHeader := aClone(oBrw:aHeader)
	Local nPosCod := ASCAN(aHeader,{|x|x[2] = "DT_COD"})
	Local nPosDesc:= ASCAN(aHeader,{|x|x[2] = "DT_DESC"})
	Local nPosNCM := 0 //ASCAN(aHeader,{|x|x[2] = "DT_POSIPI"})
	Local cNcmSb1 := ""

	If SDT->(FieldPos("DT_POSIPI")) > 0
		nPosNCM := ASCAN(aHeader,{|x|x[2] = "DT_POSIPI"})
	EndIf

	If !Empty(aColsAt[n][nPosCod])
		oBrw:aCols[n][nPosDesc] := GetAdvFVal("SB1","B1_DESC",_cFilSB1 + aColsAt[n][nPosCod],1)	//Posicione("SB1",1,_cFilSB1+aColsAt[n][nPosCod],"B1_DESC")
	EndIf
	If nPosNCM > 0
		//If Empty(aColsAt[n][nPosNCM])
			cNcmSb1 := GetAdvFVal("SB1","B1_POSIPI",_cFilSB1 + aColsAt[n][nPosCod],1)
			If !Empty(cNcmSb1)
				oBrw:aCols[n][nPosNCM] := cNcmSb1 	//Posicione("SB1",1,_cFilSB1+aColsAt[n][nPosCod],"B1_DESC")
			EndIf	
		//EndIf
	EndIf	

Return lRet

Static Function SDTGRAVA(nOpc,lLote,lSelecao) //(2 = Visualização ,3 = Gera NFe ,4 = Alteração,5 = Exclusão, 6 = Automatico)   aHeaderSDT/*aHeaderAux*/,aColsSDT
	//Local lRet 	   := .F.
	Local aCols    := {} //Iif(nOpc == 6,aColsSDT,Iif(!lSelecao,aClone(oBrw:aCols),aColsSDT))
	Local aHeader  := {} //Iif(nOpc == 6,aHeaderSDT,Iif(!lSelecao,aClone(oBrw:aHeader),aHeaderSDT))
	Local nPosCod  := 0  //ASCAN(aHeader,{|x|x[2] = "DT_COD"})
	Local nPosDesc := 0  //ASCAN(aHeader,{|x|x[2] = "DT_DESC"})
	Local nPosNCM  := 0

	Local nPosCdFr := 0  //ASCAN(aHeader,{|x|x[2] = "DT_PRODFOR"})
	Local nPosItem := 0  //ASCAN(aHeader,{|x|x[2] = "DT_ITEM"})
	Local nPosPedc := 0
	Local nPosItPD := 0
	Local nPosNFOr := 0
	Local nPosSrOr := 0
	Local nPosItOr := 0

	Local lTudoOk  := .T.
	Local lDeleted := .F.
	Local x		   := 0
	Local nY	   := 0
	Local lGeraNf  := .F.
	Local lErro    := .F.
	Local _cCMXML22 := SuperGetMv( "MV_CMXML22" , .F. , "" ,  )
	
	Private	lPcNfe	:= GETMV("MV_PCNFE") // Guarda o conteudo do parametro

	If !lSelecao
		aCols    := Iif(nOpc == 6,aColsSDT,aClone(oBrw:aCols))
		aHeader  := Iif(nOpc == 6,aHeaderSDT,aClone(oBrw:aHeader))
	Else
		aCols    := aColsSDT//aClone(oBrw:aCols)
		aHeader  := aHeaderSDT//aClone(oBrw:aHeader)
		If nOpc == 3
			lTudoOk  := .T.
		EndIf
	EndIf

//aHeader  := Iif(nOpc == 6,aHeaderSDT,aClone(oBrw:aHeader))
	nPosCod  := ASCAN(aHeader,{|x|x[2] = "DT_COD"})
	nPosDesc := ASCAN(aHeader,{|x|x[2] = "DT_DESC"})
	nPosCdFr := ASCAN(aHeader,{|x|x[2] = "DT_PRODFOR"})
	nPosItem := ASCAN(aHeader,{|x|x[2] = "DT_ITEM"})
	nPosVIt  := ASCAN(aHeader,{|x|x[2] = "DT_VUNIT"}) //aAdd(aAlterGDa,"DT_VUNIT")
	nPosVTot := ASCAN(aHeader,{|x|x[2] = "DT_TOTAL"}) //aAdd(aYesFields,"DT_TOTAL")
	
	
	If SDT->(FieldPos("DT_POSIPI")) > 0
		nPosNCM := 0
	EndIf	

	If SDT->(FieldPos("DT_PEDIDO")) > 0
		nPosPedc := ASCAN(aHeader,{|x|x[2] = "DT_PEDIDO"})
		nPosItPD := ASCAN(aHeader,{|x|x[2] = "DT_ITEMPC"})
	EndIf

	If SDT->(FieldPos("DT_NFORI")) > 0
		nPosNFOr := ASCAN(aHeader,{|x|x[2] = "DT_NFORI"})
		nPosSrOr := ASCAN(aHeader,{|x|x[2] = "DT_SERIORI"})
		nPosItOr := ASCAN(aHeader,{|x|x[2] = "DT_ITEMORI"})
	EndIf

	If nOpc == 2

		Return

	ElseIf nOpc == 3
		If !lSelecao
			For x:= 1 To Len(aCols)
				If ValType(aCols[x,Len(aCols[x])]) == "L"
					lDeleted := aCols[x,Len(aCols[x])]      /// Se esta Deletado
				End
				If !lDeleted      /// Se nao esta Deletado
					DbSelectArea("SDT")
					DbSetOrder(2)//DT_FILIAL+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE+DT_PRODFOR
					If DbSeek(_cFilSDS+SDS->(DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE+aCols[x][nPosCdFr]))
						RecLock("SDT",.F.)
						If SDT->(FieldPos("DT_PEDIDO")) > 0
							If nPosPedc > 0
								SDT->DT_PEDIDO := aCols[x][nPosPedc]
							EndIf
							If nPosItPD > 0
								SDT->DT_ITEMPC := aCols[x][nPosItPD]
							EndIf
						EndIf

						If SDT->(FieldPos("DT_POSIPI")) > 0
							If !Empty(aCols[x][nPosCod])
								SDT->DT_POSIPI := Posicione("SB1",1,_cFilSB1+aCols[x][nPosCod],"B1_POSIPI")
							EndIf	
						EndIf	

						If SDT->(FieldPos("DT_NFORI")) > 0
							SDT->DT_NFORI := aCols[x][nPosNFOr]
							SDT->DT_SERIORI := aCols[x][nPosSrOr]
							SDT->DT_ITEMORI := aCols[x][nPosItOr]
						EndIf
						If !Empty(aCols[x][nPosCod])
							If !Empty(aCols[x][nPosCod])
								//RecLock("SDT",.F.)
								SDT->DT_COD := aCols[x][nPosCod]
								//MsUnlock("SDT")
								cUnidXml := ""
								If SDT->(FieldPos("DT_XUM")) > 0
									cUnidXml := SDT->DT_XUM
								EndIf
								U_SDTSA5(SDS->DS_FORNEC,SDS->DS_LOJA,SDT->DT_PRODFOR,SDT->DT_COD,.F.,""		  ,""	  ,SDS->DS_TIPO,cUnidXml) //
								// DTSA5(cCodigo	   ,cLoja	    ,cProduto	    ,cProduto2  ,.T.,cDscPrXml,cNcmXml,cTipoNF)
							EndIf
						EndIf
						/*If SDT->DT_VUNIT <> aCols[x][nPosVIt]
							SDT->DT_VUNIT := aCols[x][nPosVIt]
						EndIf
						If SDT->DT_TOTAL <> aCols[x][nPosVTot]
							SDT->DT_TOTAL := aCols[x][nPosVTot]
						EndIf*/
						MsUnlock("SDT")
					Else
						lTudoOk := .F.
					EndIf
				EndIf
			Next
		EndIf
		If lTudoOk
			lGeraNf := .t.
		EndIf
	ElseIf nOpc == 4

		For x:= 1 To Len(aCols)
			If ValType(aCols[x,Len(aCols[x])]) == "L"
				lDeleted := aCols[x,Len(aCols[x])]      /// Se esta Deletado
			End
			If !lDeleted      /// Se nao esta Deletado
				_cQuery := ""
				_cQuery := " SELECT R_E_C_N_O_ AS RECNO FROM "+RetSqlName("SDT")
				_cQuery += " WHERE DT_FILIAL = '"+_cFilSDT+"'"
				_cQuery += " AND DT_FORNEC = '"+SDS->DS_FORNEC+"'"
				_cQuery += " AND DT_LOJA =  '"+SDS->DS_LOJA+"'"
				_cQuery += " AND DT_DOC = '"+SDS->DS_DOC+"'"
				_cQuery += " AND DT_SERIE = '"+SDS->DS_SERIE+"'"
				_cQuery += " AND DT_ITEM = '"+aCols[x][nPosItem]+"'"
				_cQuery += " AND D_E_L_E_T_ = '' "

				If Select("TRB") > 0
					TRB->(dbCloseArea())
				EndIf

				TcQuery _cQuery new Alias "TRB"

				If !TRB->(EOF()) .AND. !TRB->(BOF())

					DbSelectArea("SDT")
					DbGoto(TRB->(RECNO))
					RecLock("SDT",.F.)
					If SDT->(FieldPos("DT_PEDIDO")) > 0
						If nPosPedc > 0
							SDT->DT_PEDIDO := aCols[x][nPosPedc]
						EndIf
						If nPosItPD > 0
							SDT->DT_ITEMPC := aCols[x][nPosItPD]
						EndIf
					EndIf
					If SDT->(FieldPos("DT_NFORI")) > 0
						SDT->DT_NFORI := aCols[x][nPosNFOr]
						SDT->DT_SERIORI := aCols[x][nPosSrOr]
						SDT->DT_ITEMORI := aCols[x][nPosItOr]
					EndIf
					If SDT->DT_VUNIT <> aCols[x][nPosVIt]
						SDT->DT_VUNIT := aCols[x][nPosVIt]
					EndIf
					If SDT->DT_TOTAL <> aCols[x][nPosVTot]
						SDT->DT_TOTAL := aCols[x][nPosVTot]
					EndIf
					//If !Empty(aCols[x][nPosCod])
					//	If !Empty(aCols[x][nPosCod])
					SDT->DT_COD := aCols[x][nPosCod]
					//	EndIf
					//EndIf
					MsUnlock("SDT")

					cUnidXml := ""
					If SDT->(FieldPos("DT_XUM")) > 0
						cUnidXml := SDT->DT_XUM
					EndIf

					If !Empty(SDT->DT_COD)// Gera Amaração
						U_SDTSA5(SDS->DS_FORNEC,SDS->DS_LOJA,SDT->DT_PRODFOR,SDT->DT_COD,.F.,""		  ,""	  ,SDS->DS_TIPO,cUnidXml) //
					EndIf

					If Empty(SDT->DT_COD) .And. !lErro
						lErro := .T.
					EndIf
				EndIf

				If Select("TRB") > 0
					TRB->(dbCloseArea())
				EndIf

			EndIf
		Next

		If !lErro
			RecLock("SDS",.F.)
			SDS->DS_STATUS  := ""
			SDS->DS_DOCLOG  := ""
			SDS->DS_OK		:= ""
			MsUnlock("SDS")
		Else
			RecLock("SDS",.F.)
			SDS->DS_STATUS := "E"
			SDS->DS_DOCLOG := "Nota Fiscal com itens sem amarração Produto x Fornecedor"
			SDS->DS_OK	   := ""
			MsUnlock("SDS")
		EndIf

	ElseIf nOpc == 5  // Excluir
		If !lSelecao .And. !lLote
			If Aviso("Atenção","Confirma a Exclusão do documento",{"Sim","Não"})== 2
				Return
			EndIf
		EndIf
		If SDS->DS_STATUS <> "P"
			DbSelectArea("SDT")
			DbSetOrder(1)
			If DbSeek(_cFilSDT+SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE))
				While SDT->(!Eof()) .AND.;
						_cFilSDS+SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE) == _cFilSDT+SDT->(DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE)

					If  RecLock("SDT",.F.)
						SDT->(DbDelete())
						MsUnlock("SDT")
					EndIf
					SDT->(DbSkip())
				End
				If  RecLock("SDS",.F.)
					SDS->(DbDelete())
					MsUnlock("SDS")
				EndIf
			EndIf
		EndIf

	ElseIf nOpc == 6
		lGeraNf := .t.
	EndIf

	If lGeraNF

		If SuperGetMv( "MV_CMXML13" , .F. , "" ,  )  == "S" // GetMV("MV_CMXML13") == "S"
			aRet := U_COMXCHV(SDS->DS_CHAVENF,.T.,.T.,.T.)//(cChaveNFe,lLote,lJob,lWeb)
		Else
			aRet:={.F.,"TSS não Configurado. Sem consulta de Chave de NF-e junto a SEFAZ"}
		EndIf

		If !aRet[1]
			lMsErroAuto := .F.
			DbSelectArea("SF1")
			dbSetOrder(1)  //F1_FILIAL+F1_DOC+F1_SERIE+F1_FORNECE+F1_LOJA+F1_TIPO
			//DbGoTop()
			If !DbSeek(xFilial("SF1")+SDS->(DS_DOC+DS_SERIE+SDS->DS_FORNEC+DS_LOJA))
				_aSF1 := {} //cTipoNF
				cTipoNF := SDS->DS_TIPO
				//If cTipoNF == "C"
				//	cTipoNF := "I"
				//EndIf	
				aAdd(_aSF1,{"F1_FILIAL"      ,SDS->DS_FILIAL         ,Nil})
				aAdd(_aSF1,{"F1_TIPO"        ,cTipoNF		         ,Nil})
				aAdd(_aSF1,{"F1_FORMUL"      ,SDS->DS_FORMUL         ,Nil})
				aAdd(_aSF1,{"F1_DOC"         ,SDS->DS_DOC            ,Nil})
				aAdd(_aSF1,{"F1_SERIE"       ,SDS->DS_SERIE          ,Nil})
				aAdd(_aSF1,{"F1_EMISSAO"     ,SDS->DS_EMISSA	     ,Nil})
				aAdd(_aSF1,{"F1_FORNECE"     ,SDS->DS_FORNEC         ,Nil})
				aAdd(_aSF1,{"F1_LOJA"        ,SDS->DS_LOJA           ,Nil})
				aAdd(_aSF1,{"F1_ESPECIE"     ,SDS->DS_ESPECI         ,Nil})
				aAdd(_aSF1,{"F1_DTDIGIT"     ,SDS->DS_DATAIMP	     ,Nil})
				aAdd(_aSF1,{"F1_EST"         ,SDS->DS_EST		     ,Nil})
				aAdd(_aSF1,{"F1_CHVNFE"      ,SDS->DS_CHAVENF		 ,Nil})
				aAdd(_aSF1,{"F1_HORA"        ,SubStr(Time(),1,5)     ,Nil})

				cSeek  		:= _cFilSDS+SDS->(DS_CNPJ+DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE)
				bWhile 		:= {|| _cFilSDT+SDT->(DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE) }
				If nOpc == 3 .Or. nOpc == 4  //(2 = Visualização ,3 = Gera NFe ,4 = Alteração,5 = Exclusã
					_aSD1 := {}
					DbSelectarea("SDT")
					DbSetOrder(1) //DT_FILIAL+DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE
					//DbGoTop()
					If DbSeek(_cFilSDT+SDS->(DS_CNPJ+SDS->DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE))
						While !Eof() .And. SDS->(DS_FILIAL+DS_CNPJ+SDS->DS_FORNEC+DS_LOJA+DS_DOC+DS_SERIE) == SDT->(DT_FILIAL+DT_CNPJ+DT_FORNEC+DT_LOJA+DT_DOC+DT_SERIE)

							alItens:={}
							aAdd(alItens,{"D1_FILIAL"   , SDT->DT_FILIAL  ,NIL})
							aAdd(alItens,{"D1_DOC"      , SDT->DT_DOC     ,NIL})
							aAdd(alItens,{"D1_SERIE"    , SDT->DT_SERIE   ,NIL})
							aAdd(alItens,{"D1_FORNECE"  , SDT->DT_FORNEC  ,NIL})
							aAdd(alItens,{"D1_LOJA"     , SDT->DT_LOJA    ,NIL})
							aAdd(alItens,{"D1_ITEM"     , StrZero(Val(SDT->DT_ITEM),4),NIL})
							aAdd(alItens,{"D1_COD"      , SDT->DT_COD     ,NIL})

							If SDT->(FieldPos("DT_UM")) > 0
								If !Empty(SDT->DT_UM)
									aAdd(alItens,{"D1_UM",	SDT->DT_UM,  	 NIL})
								EndIf
							EndIf
							If SDT->(FieldPos("DT_QTSEGUM")) > 0
								If SDT->(FieldPos("DT_SEGUM")) > 0
									If SDT->DT_QTSEGUM > 0
										If !Empty(SDT->DT_SEGUM)
											aAdd(alItens,{"D1_SEGUM",	SDT->DT_SEGUM,  	 NIL})
											aAdd(alItens,{"D1_QTSEGUM",	SDT->DT_QTSEGUM,  	 NIL})
										EndIf
									EndIf
								EndIf
							EndIf

							aAdd(alItens,{"D1_QUANT"    , SDT->DT_QUANT   ,NIL})

							aAdd(alItens,{"D1_VUNIT"    , SDT->DT_VUNIT   ,NIL})
							aAdd(alItens,{"D1_TOTAL"    , SDT->DT_TOTAL   ,NIL})

							If !Empty(SDT->DT_PEDIDO) .And. _cCMXML22 == "S" //GetMv("MV_CMXML22") == "S"
								aAdd(alItens,{"D1_PEDIDO", SDT->DT_PEDIDO, NIL})
								aAdd(alItens,{"D1_ITEMPC", SDT->DT_ITEMPC, NIL})
							EndIf
							If SDT->(FieldPos("DT_NFORI")) > 0
								aAdd(alItens,{"D1_NFORI", 	 SDT->DT_NFORI, 	 NIL})
								aAdd(alItens,{"D1_SERIORI",  SDT->DT_SERIORI, 	 NIL})
								aAdd(alItens,{"D1_ITEMORI",  SDT->DT_ITEMORI, 	 NIL})
							EndIf
							If SDT->(FieldPos("DT_XTES")) > 0
								aAdd(alItens,{"D1_TES", 	 SDT->DT_XTES, 	 NIL})
							EndIf
							If SDS->(FieldPos("DS_VALMERC")) > 0
								If SDT->DT_VALDESC > 0
									aAdd(alItens,{"D1_VALDESC", SDT->DT_VALDESC,	 NIL})
								Endif
								If SDT->DT_VALFRE > 0
									aAdd(alItens,{"D1_VALFRE", 	SDT->DT_VALFRE,		 NIL})
								Endif
								If SDT->DT_SEGURO > 0
									aAdd(alItens,{"D1_SEGURO", 	SDT->DT_SEGURO,		 NIL})
								EndIf
								If SDT->DT_DESPESA > 0
									aAdd(alItens,{"D1_DESPESA",	SDT->DT_DESPESA,  	 NIL})
								Endif
							EndIf

							If SDS->DS_TIPO == "C"
								DbSelectArea("SA5")
								SA5->(DbSetOrder(1))
								If SA5->(DbSeek(_cFilSA5+SDT->DT_FORNEC+SDT->DT_LOJA+SDT->DT_COD)) .And. SA5->(FieldPos("A5_TESCP")) > 0
									If Empty(SA5->A5_TESCP)
										If SDS->(FieldPos("DS_VALMERC")) > 0
											SDS->(RecLock("SDS",.F.))
											SDS->DS_DOCLOG := "Doc. Entrada Compl. Preço! Será necessário cadastrar o Tp.Entr. para nota Compl. Preço na rotina de Produto x Fornecedor."
											SDS->DS_STATUS := 'E'
											SDS->DS_OK     := ""
											SDS->(MsUnlock())
										Else
											If !lLote
												Aviso("Atenção","Doc. Entrada Compl. Preço! Será necessário cadastrar o Tp.Entr. para nota Compl. Preço na rotina de Produto x Fornecedor.",{"Voltar"},2)  //
											EndIf
										EndIf
										alRet := {}
										Exit
									Else
										aAdd(alItens,{"D1_TES", SA5->A5_TESCP, NIL})
									EndIf
								EndIf
							EndIf
							aAdd(_aSD1,alItens)

							DbSkip()
						End
					EndIf
					// Ordena por item
					ASORT(_aSD1,,,{|X,Y| X[6] < Y[6]})
					Begin Transaction
						lAutoErrNoFile:= .T.//MostraErro()
						lMsErroAuto := .F.
						DbSelectArea("SF1")
						DbSetOrder(1)

						DbSelectArea("SD1")
						DbSetOrder(1)

						If lPcNfe
							PutMV("MV_PCNFE",.F.)
						EndIf

						If !lLote
							MsgRun("Aguarde gerando Pré-Nota de Entrada...",,{|| MSExecAuto({|x,y,z| MATA140(x,y,z)},_aSF1,_aSD1,3 )})
						Else
							MSExecAuto({|x,y,z| MATA140(x,y,z)},_aSF1,_aSD1,3,,0 )
						EndIf

						If lPcNfe
							PutMV("MV_PCNFE",.T.)
						EndIf

						If !lMsErroAuto
							//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
							//³ APOS EXECUTADA A ROTINA AUTOMATICA                 ³
							//³ ATUALIZA REGISTRO ( STATUS, DATA IMPORTACAO ...)   ³
							//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
							dbSelectArea("SDS")
							RecLock("SDS",.F.)
							SDS->DS_STATUS  :="P"
							SDS->DS_USERPRE := cUserName
							SDS->DS_DATAPRE := dDataBase
							SDS->DS_HORAPRE := Time()
							SDS->DS_OK	    := ""
							SDS->DS_DOCLOG  :=  cValToChar(aRet[2])
							MsUnlock("SDS")
							If !lLote
								Aviso("Atenção", "Pré-Nota gerada com Sucesso!" ,{"Ok"})
							EndIf
						Else
							cErroExAut := ""
							aErro := GetAutoGRLog()
							For nY := 1 To Len(aErro)
								cErroExAut += aErro[nY] +ENTER
							Next nY
							MostraErro()
							DisarmTransaction()
							RecLock("SDS",.F.)
							SDS->DS_DOCLOG := cValToChar(cErroExAut)
							SDS->DS_STATUS := 'E'
							SDS->DS_OK	   := ""
							MsUnlock()
							If !lLote
								If SuperGetMv( "MV_CMXML21" , .F. , "" ,  )  == "S" //GETMV("MV_CMXML21") == "S"
									MostraErro()
								EndIf
							EndIf
						EndIf
					End Transaction
				Else
					If !lLote
						Aviso("Atenção","Documento ja cadastrado.",{"Voltar"})
					EndIf
				EndIf
			Else
				If !lLote
					Aviso("Atenção","Já existe Documento Fiscal com este numero/serie para o Fornecedor. Verifique",{"Voltar"})
				EndIf
				RecLock("SDS",.F.)
				SDS->DS_DOCLOG := "Já existe Documento Fiscal com este numero/serie para o Fornecedor. Documento Importado para guarda do XML."
				SDS->DS_STATUS := "P"
				SDS->DS_OK	   := ""
				MsUnlock("SDS")
			EndIf
		Else
			DbSelectArea("SDS")
			RecLock("SDS",.F.)
			SDS->DS_STATUS  :="X"
			SDS->DS_DATAPRE := CtoD("")
			SDS->DS_OK	    := ""
			SDS->DS_DOCLOG  := cValToChar(aRet[2])
			MsUnlock("SDS")
		EndIf
	EndIF
Return

Static Function SDSXML(nTipo)
	Local aAreaSDT 	 := SDT->(GetArea())
	Local aAreaSDS 	 := SDS->(GetArea())
	//Local _cPrgXML := "SDSXML"
	Local _cTitulo := "Exportação de XML"
	Local _Mensagem:= "Exportação de arquivo xml. Deseja Exportar NF ?"
	Local _nOpcao  := 0
	//Local aParam   := {}
	Private _cDirXML := ""
	Private _nAtual  := 0
	Private lSelecao :=.F.

	Default nTipo := 0

	If SDS->(Eof()) .And. SDS->(Bof())
		Aviso("Atenção","Sem Itens para executar esta opção. ",{"Voltar"})
		Return
	EndIf

	If nTipo == 0
		If _nMarc > 0
			_nOpcao := 3
		Else
			_nOpcao := Aviso(_cTitulo,_Mensagem,{"Corrente","Intervalo","Fechar"}) //Aviso(_cTitulo,_Mensagem,{"Corrente","Intervalo","Seleção","Fechar"})
			If _nOpcao == 3
				Return
			EndIf
		EndIf

	Else
		_nOpcao  := 1
	EndIf

	Pergunte(cParRot,.f.)
	Processa({|lEnd|SDSXMLEX(_nOpcao)})
	Pergunte(cParRot,.f.)

	If _nAtual > 0
		Aviso("Atenção","Gravados "+AllTrim( Str(_nAtual))+" arquivos XML no diretorio "+_cDirXML,{"Ok"})
	Else
		Aviso("Atenção","Nenhum arquivo gerado. Verifique os paramentros.",{"Ok"})
	EndIf

	RestArea(aAreaSDT)
	RestArea(aAreaSDS)
Return

Static Function SDSXMLEX(_nOpcao)//(aParam,lSelecao,_cDirXML)"Corrente","Intervalo","Seleção"
	//Local aArea    := GetArea()
	//Local _nReg	   := SDS->(RecNo())
	Local _cPrgXML := "SDSXML"
	Local _cFilXML := "DS_FILIAL ='"+_cFilSDS+"'"
	Local _nTotal  := 0
	Local _cDirAno := ""
	Local _cArqOrg := ""
	Local _cDirGRV := ""
	Local _cQuery   := ""
//cFilAtua := SDS->(DBFILTER())
	Pergunte(_cPrgXML,.f.)
	If _nOpcao == 1    //"Corrente","Intervalo","Seleção"
		_cFilXML += " And DS_DOC    >='"+SDS->DS_DOC+	"' And DS_DOC   <='"+SDS->DS_DOC+"'"
		_cFilXML += " And DS_SERIE  >='"+SDS->DS_SERIE+	"' And DS_SERIE <='"+SDS->DS_SERIE+"'"
		_cFilXML += " And DS_EMISSA >='"+dtos(SDS->DS_EMISSA)+"' And DS_EMISSA <='"+dtos(SDS->DS_EMISSA)+"'"
		_cFilXML += " And DS_FORNEC >='"+SDS->DS_FORNEC+"' And DS_FORNEC<='"+SDS->DS_FORNEC+"'"
		_cFilXML += " And DS_LOJA   >='"+SDS->DS_LOJA+	"' And DS_LOJA  <='"+SDS->DS_LOJA+"'"
		If SDS->(FieldPos("DS_DATAPRE")) > 0
			_cFilXML += " And DS_DATAPRE   >='"+dtos(SDS->DS_DATAPRE)+	"' And DS_DATAPRE  <='"+dtos(SDS->DS_DATAPRE)+"'"
		EndIf

	ElseIf _nOpcao == 2//"Corrente","Intervalo","Seleção"
		If !Pergunte(_cPrgXML,.t.)
			Return
		EndIf
		_cFilXML += " And DS_DOC    >='"+MV_PAR01+"' And  DS_DOC   <='"+MV_PAR02+"'"
		_cFilXML += " And DS_SERIE  >='"+MV_PAR03+"' And  DS_SERIE <='"+MV_PAR04+"'"
		_cFilXML += " And DS_EMISSA >='"+dtos(MV_PAR05)+"' And DS_EMISSA<='"+dtos(MV_PAR06)+"'"
		_cFilXML += " And DS_FORNEC >='"+MV_PAR07+"' And  DS_FORNEC<='"+MV_PAR08+"'"
		_cFilXML += " And DS_LOJA   >='"+MV_PAR09+"' And  DS_LOJA  <='"+MV_PAR10+"'"
		If SDS->(FieldPos("DS_DATAPRE")) > 0
			_cFilXML += " And DS_DATAPRE   >='"+dtos(MV_PAR11)+	"' And DS_DATAPRE  <='"+dtos(MV_PAR12)+"'"
		EndIf
		If SDS->(FieldPos("DS_XMOD")) > 0 .and. SuperGetMv( "MV_CMXML28" , .F. , "" ,  )  == "S" //GetMv("MV_CMXML28")=="S"
			If MV_PAR14== 1
				_cFilXML += " And DS_XMOD = '1'
			ElseIf MV_PAR14 == 2
				_cFilXML += " And DS_XMOD = '2'
			EndIf
		EndIF
//
	ElseIf _nOpcao == 3//"Corrente","Intervalo","Seleção"
		_cFilXML += " And DS_OK = '"+ cMarca+"'"
	EndIf
	_cFilXML += " AND SDS.D_E_L_E_T_ = '' "

	_cDirXML := cGetFile ( "Arquivo XML|*.xml","Exportar XML",1,"C:\", .T., GETF_LOCALHARD+GETF_RETDIRECTORY, .T., .T. )

	If Empty(_cDirXML)
		Return
	EndIf
	_cQuery := "SELECT COUNT(*) as nReg FROM " + RetSqlName("SDS") + " SDS "
	_cQuery += " WHERE "+_cFilXML
	_cQuery := ChangeQuery(_cQuery)

	If Select("TRB") > 0
		TRB->(dbCloseArea())
	EndIf

	TcQuery _cQuery new Alias "TRB"
	_nTotal := TRB->NREG

	If Select("TRB") > 0
		TRB->(dbCloseArea())
	EndIf

	_cQuery := "SELECT DS_EMISSA,DS_CHAVENF,DS_ARQUIVO,DS_CNPJ"

	If SDS->(FieldPos("DS_XMOD")) > 0
		_cQuery+= ",DS_XMOD"
	Else
		_cQuery+= ", '1' AS DS_XMOD"
	EndIf

	_cQuery+= " FROM " + RetSqlName("SDS") + " SDS "
	_cQuery += " WHERE "+_cFilXML
	_cQuery := ChangeQuery(_cQuery)

	If Select("TRB") > 0
		TRB->(dbCloseArea())
	EndIf

	TcQuery _cQuery new Alias "TRB"

	DbSelectArea("TRB")
	Dbgotop()

	ProcRegua(_nTotal)
	While TRB->(!Eof())//SDS->(!Eof())
		_nAtual += 1
		_cArqOrg := Alltrim(TRB->DS_ARQUIVO)//+".xml"
		_cDircgc := _cDirXML+cCgcEmp+"\"
		_cDirAno := _cDirXML+cCgcEmp+"\"+AllTrim(Str(Year(STOD(TRB->DS_EMISSA))))+"\"

		MakeDir(_cDircgc) //CRIA DIRETOTIO ANO
		MakeDir(_cDirAno) //CRIA DIRETOTIO ANO

		_cDirNFE := _cDirAno+"NFE\"
		_cDirCTE := _cDirAno+"CTE\"

		IncProc("Gravando XML. Aguarde ..."+AllTrim( Str(_nAtual) )+" de "+AllTrim( Str(_nTotal) ))
		If TRB->DS_XMOD == '1'
			c2StartPath	:= Trim(cStartLido)+AllTrim(Str(Year(STOD(TRB->DS_EMISSA))))+"\"
			c3StartPath	:= Trim(c2StartPath)+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"	//MES
			MakeDir(_cDirNFE) //CRIA DIRETOTIO MES
			If MV_PAR13 == 1
				_cDirGRV := _cDirNFE+TRB->DS_CNPJ+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			ElseIf MV_PAR13 == 2
				_cDirGRV := _cDirNFE+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
				_cDirGRV := _cDirNFE+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"+TRB->DS_CNPJ+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			Else
				_cDirGRV := _cDirNFE//+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			EndIf
		Else
			c2StartPath	:= Trim(cStrtPthcte)+AllTrim(Str(Year(STOD(TRB->DS_EMISSA))))+"\"
			c3StartPath	:= Trim(c2StartPath)+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"	//MES
			MakeDir(_cDirCTE) //CRIA DIRETOTIO MES
			If MV_PAR13 == 1 //DS_CNPJ
				_cDirGRV := _cDirCTE+TRB->DS_CNPJ+"\"//AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			ElseIf MV_PAR13 == 2
				_cDirGRV := _cDirCTE+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
				_cDirGRV := _cDirCTE+AllTrim(Str(Month(STOD(TRB->DS_EMISSA))))+"\"+TRB->DS_CNPJ+"\"
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			Else
				_cDirGRV := _cDirCTE
				MakeDir(_cDirGRV) //CRIA DIRETOTIO MES
			EndIf
		EndIf

		CpyS2T(c3StartPath+_cArqOrg, _cDirGRV)
		TRB->(DbSkip())
	End

	If Select("TRB") > 0
		TRB->(dbCloseArea())
	EndIf

Return

Static Function AjustaAMB()
	cIniFile	:= GetADV97()
	cCgcEmp	    := If(!Empty(SM0->M0_CGC),SM0->M0_CGC,"19654062000145")
//nfe
	cStartPath 	:= GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'NFE\'+cCgcEmp+'\ENTRADA\'
	cStartLido	:= Trim(cStartPath)+"LIDO\"
	c2StartPath	:= Trim(cStartLido)+AllTrim(Str(Year(Date())))+"\"
	c3StartPath	:= Trim(c2StartPath)+AllTrim(Str(Month(Date())))+"\"	//MES
	cStartError	:= Trim(cStartPath)+"ERRO\"

//CRIA DIRETORIOS
	MakeDir(GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'NFE\')
	MakeDir(GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'NFE\'+cCgcEmp)
	MakeDir(Trim(cStartPath)) //CRIA DIRETOTIO ENTRADA
	MakeDir(cStartLido) //CRIA DIRETORIO ARQUIVOS IMPORTADOS
	MakeDir(c2StartPath) //CRIA DIRETOTIO ANO
	MakeDir(c3StartPath) //CRIA DIRETOTIO MES
	MakeDir(cStartError) //CRIA DIRETORIO ERRO

//cte
	cStrtPthcte	:= GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'CTE\'+cCgcEmp+'\ENTRADA\'
	cStrtLdocte	:= Trim(cStrtPthcte)+"LIDO\"
	c2StrPthcte	:= Trim(cStrtLdocte)+AllTrim(Str(Year(Date())))+"\"
	c3StrPthcte	:= Trim(c2StrPthcte)+AllTrim(Str(Month(Date())))+"\"	//MES
	cStrErrocte	:= Trim(cStrtPthcte)+"ERRO\"

//CRIA DIRETORIOS
	MakeDir(GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'CTE\')
	MakeDir(GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'CTE\'+cCgcEmp)
	MakeDir(Trim(cStrtPthcte)) //CRIA DIRETOTIO ENTRADA
	MakeDir(cStrtLdocte) //CRIA DIRETORIO ARQUIVOS IMPORTADOS
	MakeDir(c2StrPthcte) //CRIA DIRETOTIO ANO
	MakeDir(c3StrPthcte) //CRIA DIRETOTIO MES
	MakeDir(cStrErrocte) //CRIA DIRETORIO ERRO

Return

/*
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³  ReadXML ºAutor  ³Paulo Bindo		 º Data ³  30/01/12   º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDescricao ³ Funcao para leitura de XMLs de NFe no diretorio de downloadº±±
±±º			 ³ e geracao da pre-nota de entrada.						  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºAtualização³ Autor  ³Ricardo Patay Sotomayor		 º Data ³  02/02/15   º±±
±±ºReadXML    ³ Criado Tratamento de  CGC na Guarda do Arquivo  		  º±±
±±º			  ³	Separação de Fontes 									  º±±
±±º			  ³	Ajuste em rotina de envio de Email						  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ GENERICO			                                          º±±
±±ÈÍÍÍÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¼±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
*/
User Function ReadXML(cFile,lJob,lWeb,lLote,cPathR)
	//Local aAreaSDS:= SDS->(GetArea())
	//Local aAreaSDT:= SDT->(GetArea())
	Local cProduto	:= CriaVar("DT_COD")
	Local cXML      := ""
	//Local cXMLOrig  := ""
	Local cError    := ""
	Local cWarning  := ""
	Local cCGC	    := ""
	Local cInsc		:= ""
	Local cInsDes   := ""
	//Local cNomF		:= ""

	Local cxNome	:= ""
	Local cxFant    := ""
	//Local cxNat     := ""

	Local cTipoNF   := ""
	Local cTabEmit  := ""
	Local cDoc	    := ""
	Local cSerie    := ""
	Local cCodigo   := ""
	Local cLoja	    := ""
	//Local cCampo1   := ""
	//Local cCampo2   := ""
	//Local cCampo3   := ""
	//Local cCampo4   := ""
	//Local cCampo5   := ""
	//Local cQuery    := ""
	Local lFound    := .F.
	Local lProces   := .T.
	//Local lCFOPEsp  := .T.
	Local nX		:= 0
	Local nY		:= 0
	Local oFullXML  := NIL
	Local oAuxXML   := NIL
	Local oXml	    := NIL
	Local aItens    := {}
	Local aHeadSDS  := {}
	Local aItemSDT  := {}
	//Local oDlg
	Local cProduto2 := CriaVar("DT_COD")
	Local _nRetAv   := 0
	Local _cnatOp	:= ""
	Local cTipoFrete := ""
	Local cCNPJTran  := ""
	Local cCodTransp := ""
	Local cPlacaTran := ""
	Local nPesoLiq   := 0
	Local nPesoBruto := 0
	Local aQtdVol	 := {}
	Local aEspVol	 := {}

	Local cPedido	 := Space(TamSx3("DT_PEDIDO")[1])
	Local cItemPed	 := Space(TamSx3("DT_ITEMPC")[1])

	Local cCFOP      :='N'
	Local cCFOPNF    := ""
	Local lVldSdt    := SDT->(FieldPos("DT_CFOP")) > 0

//Local cNFECFAP  := SuperGetMV("MV_NFECFAP",.F.,"")
	Local cNFECFAP   := SuperGetMV("MV_CMXML16",.F.,"")  //bonificação
	Local cNFECFBN   := SuperGetMV("MV_CMXML17",.F.,"")  //beneficiamento
	Local cNFECFDV   := SuperGetMV("MV_CMXML18",.F.,"")  //devolução
	Local cNFECFND   := SuperGetMV("MV_CMXML19",.F.,"")  //retorno de beneficiamento de devolução
	Local _nRecSDS	:= 0
	Local cNCMSis	:= ""
	//Static lConvAsc	:= FindFunction("ConvAsc")

	Local cCMXML15   :=  SuperGetMv( "MV_CMXML15" , .F. , "" ,  )// <> "N"

	Private lStatus   	:= .F.
	Private cEmailAdm 	:= SuperGetMv( "MV_CMXML01" , .F. , "" ,  ) //GETMV("MV_CMXML01")
	Private cEmailErro  := SuperGetMv( "MV_CMXML02" , .F. , "" ,  ) //GETMV("MV_CMXML02")
	Private _cConta     := ""
	Private _cSenha		:= ""
	Private cTextoErro  := ""
	Private cAssunto 	:= ""
	Private cCorpo		:= ""
	Private lMsErroAuto := .F.

	Default lJob := .T.

	If !File(cStartPath +cFile)
		If lJob
			ConOut(Replicate("=",80))
			ConOut("ReadXML Error:")
			ConOut("Arquivo: " +cFile)
			ConOut("Ocorrencia: Arquivo inexistente.")
			ConOut(Replicate("=",80))
		Else
			Aviso("Error","Arquivo " +cFile +" inexistente.",{"OK"},2,"ReadXML")
		EndIf
		lProces := .F.
	Else

		//cXML 	:= MemoRead(cStartPath +cFile)
		If cXMLOri <> cXML
			oFile := FWFileReader():New(cStartPath +cFile)
			if (oFile:Open())
				while (oFile:hasLine())
					cXML += oFile:GetLine()
					Conout(cXML)
				end
				oFile:Close()
			endif
	
			cXMLOri := cXML
		
		EndIf
		cXML 	:= U_COMXRSC(cXML)	//remove caracteres especiais não aceitos pelo encode

		If Empty(cXML)
			cXML := cXMLOri
		EndIf

		//-- Nao processa conhecimentos de transporte
		//If "</CTE>" $ Upper(cXML)
		//	FErase(cStartPath+cFile)
		//	lProces := .F.
		//EndIf

		//<retConsReciNFe

		If !("</NFE>" $ Upper(cXML))
			//FErase(cStartPath+cFile)
			cError:= "XML não é referente a NF-e"
			lProces := .F.
		EndIf

		If lProces
			oFullXML := XmlParserFile(cStartPath + cFile,"_",@cError,@cWarning)
		EndIf

		If Empty(oFullXML) .Or. !Empty(cError)
			If lJob
				ConOut(Replicate("=",80))
				ConOut("ReadXML Error:")
				ConOut("Arquivo: " +cFile)
				ConOut("Ocorrencia: " +cError)
				ConOut(Replicate("=",80))
			Else
				If !lLote
					Aviso("Erro",cError,{"OK"},2,"ReadXML")
				EndIf
			EndIf

			//-- Move arquivo para pasta dos erros
			cArqTXT := cStartPath+cFile
			//copia o arquivo antes da transacao
			cNomNovArq  := cStartError+cFile
			If MsErase(cNomNovArq)
				__CopyFile(cArqTXT,cNomNovArq)
				cAssunto := 'Importacao XML NFe entrada com Erros'
				cCorpo   := cError //"Nota Emitida para o CPF/CNPJ:"+cCNPJInf
				//ENVIA E-MAIL
				U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
				FErase(cStartPath+cFile)
			EndIf
			lProces := .F.
		EndIf
		If lProces

			oXml    := oFullXML
			//oAuxXML := oXml
			oAuxXML := XmlChildEx(oXml,"_NFE")
			While !lFound
				//oAuxXML := XmlChildEx(oAuxXML,"_NFE")
				If !(lFound := oAuxXML # NIL)
					For nX := 1 To XmlChildCount(oXml)
						oAuxXML  := XmlChildEx(XmlGetchild(oXml,nX),"_NFE")
						lFound := oAuxXML:_InfNfe # Nil
						If lFound
							oXml := oAuxXML
							Exit
						EndIf
					Next nX
				EndIf

				If lFound
					oXml := oAuxXML
					Exit
				EndIf
			EndDo
			/*
			oXml    := oFullXML
			oAuxXML := oXml
				While !lFound
				oAuxXML := XmlChildEx(oXml,"_NFE")
					If !(lFound := oAuxXML # NIL)
						For nX := 1 To XmlChildCount(oXml)
						oAuxXML  := XmlGetchild(oXml,nX)
						oAuxXML  := XmlChildEx(oAuxXML,"_NFE")
						lFound := Iif(oAuxXML # NIL,oAuxXML:_InfNfe,.f.)
							If lFound
							oXml := oAuxXML
							Exit
							EndIf
						Next nX
					EndIf
				
					If lFound
					oXml := oAuxXML
					Exit
					Else
					Exit
					EndIf
				EndDo
			*/
			//VERIFICAR PARA QUAL FILIAL SERA IMPORTADO
			//cCNPJInf := oXml:_INFNFE:_DEST:_CNPJ:TEXT
			oAuxXml := XmlChildEx(oXml,"_INFNFE")
			//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			//³Emitente				   ³
			//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			If XmlChildEx(oAuxXml:_EMIT,"_CNPJ") # NIL
				cCGC   := oAuxXml:_EMIT:_CNPJ:TEXT
				cxNome := oAuxXml:_EMIT:_XNOME:TEXT
				If XmlChildEx(oXml:_INFNFE:_EMIT,"_XFANT") <> NIL
					cxFant := oXml:_INFNFE:_EMIT:_XFANT:TEXT
				Else
					cxFant := cxNome
				EndIf
			Else
				cCGC   := oAuxXml:_EMIT:_CPF:TEXT
				cxNome := oAuxXml:_EMIT:_XNOME:TEXT
				cxFant := cxNome
			EndIf
			If XmlChildEx(oAuxXml:_EMIT,"_IE") # NIL
				cInsc := oAuxXml:_EMIT:_IE:TEXT
			EndIf

			//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			//³Destinatario			   ³
			//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			If XmlChildEx(oAuxXml:_DEST,"_CNPJ") # NIL
				cCNPJInf := oAuxXml:_DEST:_CNPJ:TEXT
			Else
				cCNPJInf := oAuxXml:_DEST:_CPF:TEXT
			EndIf
			If XmlChildEx(oAuxXml:_DEST,"_IE") # NIL
				cInsDes := oAuxXml:_DEST:_IE:TEXT
			EndIf

			If lJob
				dbSelectArea("SM0")
				dbSetOrder(1)
				dbGoTop()
				While !Eof()
					If SM0->M0_CGC == cCNPJInf
						cFilAnt := SM0->M0_CODFIL
						cEmpAnt := SM0->M0_CODIGO
						Exit
					EndIf
					dbSkip()
				End
			Else
				If lProces .And. cCgcEmp # cCNPJInf //!(Substr(SM0->M0_CGC,0,8) $ cXML)
					cAssunto := 'Importacao XML NFe entrada com Erros'
					cCorpo   := "Nota Emitida para o CPF/CNPJ:"+cCNPJInf

					If lLote .and. SuperGetMv( "MV_CMXML08" , .F. , "" ,  ) == "N"
						lProces := .F.

						//-- Move arquivo para pasta dos erros
						cArqTXT := cStartPath+cFile
						//copia o arquivo antes da transacao
						cNomNovArq  := cStartError+cFile
						If MsErase(cNomNovArq)
							__CopyFile(cArqTXT,cNomNovArq)
							//ENVIA E-MAIL
							U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
							FErase(cStartPath+cFile)
						EndIf
					Else
						If SuperGetMv( "MV_CMXML08" , .F. , "" ,  ) == "P"  //Alltrim(GetMV("MV_CMXML08")) == "P"
							If Aviso("Atenção","Nota Emitida para o CPF/CNPJ:"+cCNPJInf+". Deseja Importar?",{"Não","Sim"})==1
								lProces := .F.
								//Else
								//	U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
							EndIf
						ElseIF SuperGetMv( "MV_CMXML08" , .F. , "" ,  ) == "S"  //Alltrim(GetMV("MV_CMXML08")) == "S"
							lProces := .T.
							//U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
						ElseIF SuperGetMv( "MV_CMXML08" , .F. , "" ,  ) == "N"  //Alltrim(GetMV("MV_CMXML08")) == "N"
							lProces := .F.
							Aviso("Atenção","Nota Emitida para o CPF/CNPJ:"+cCNPJInf+". Verifique?",{"Voltar"})
							//U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
							//Return
						EndIf
						If !lProces
							//-- Move arquivo para pasta dos erros
							cArqTXT := cStartPath+cFile
							//copia o arquivo antes da transacao
							cNomNovArq  := cStartError+cFile
							If MsErase(cNomNovArq)
								__CopyFile(cArqTXT,cNomNovArq)
								U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
								FErase(cStartPath+cFile)
							EndIf
							Return
						EndIf
					EndIf
				EndIf
			EndIf
		EndIf
	EndIf

	If lProces
		//-- Resgata o no inicial da NF-e
		//-- Verifica se este ID ja foi processado
		_cChave := Right(AllTrim(oXml:_InfNfe:_Id:Text),44)
		If ValType(XmlChildEx(oFullXML,"_NFEPROC")) == "O"
			cVerLay := Alltrim(oFullXML:_NFEPROC:_VERSAO:TEXT)
			_cTpNF  := "1" //0-entrada / 1-saída
			If XmlChildEx(oFullXML:_NFEPROC:_NFE:_INFNFE:_IDE,"_NATOP") # NIL
				_cnatOp := oFullXML:_NFEPROC:_NFE:_INFNFE:_IDE:_NATOP:TEXT
			EndIf
			If XmlChildEx(oFullXML:_NFEPROC:_NFE:_INFNFE:_IDE,"_TPNF") # NIL
				_cTpNF := oFullXML:_NFEPROC:_NFE:_INFNFE:_IDE:_TPNF:TEXT
			EndIf
		ElseIf ValType(XmlChildEx(oFullXML,"_NFE")) == "O"
			cVerLay := Alltrim(oFullXML:_NFE:_INFNFE:_VERSAO:TEXT)
			_cTpNF  := "1" //0-entrada / 1-saída
			If XmlChildEx(oFullXML:_NFE:_INFNFE:_IDE,"_NATOP") # NIL
				_cnatOp := oFullXML:_NFE:_INFNFE:_IDE:_NATOP:TEXT
			EndIf
			If XmlChildEx(oFullXML:_NFE:_INFNFE:_IDE,"_TPNF") # NIL
				_cTpNF := oFullXML:_NFE:_INFNFE:_IDE:_TPNF:TEXT
			EndIf
		EndiF
		DbSelectArea("SDS")
		cFilAtua := SDS->(DBFILTER())
		Set Filter To
		DbSetOrder(2)
		DbGoTop()

		lFound := SDS->(DbSeek(_cFilSDS+_cChave))//Filial + Chave de acesso

		//DbSelectArea("SDS")
		//Dbgotop()
		If !Empty(cFilAtua)
			Set Filter To &cFilAtua
		EndIf
		//PEGA A IDENT
		If lJob
			cIdEnt := U_COMXGETID()
		EndIf

		If !lFound
			//VERIFICA O STATUS NA RECEITA FEDERAL E EM CASO DE REJEICAO NAO IMPORTA
			If _lUsaTSS
				If lLote
					aStatus := U_COMXCHV(_cChave,lLote,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXml:_InfNfe:_Id:Text),44),cIdEnt,lJob)
					lStatus := aStatus[1]
				Else
					lStatus := U_COMXCHV(_cChave,lLote,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXml:_InfNfe:_Id:Text),44),cIdEnt,lJob)
				EndIf
			Else
				lStatus := .F.
			EndIf

			If lStatus
				If SuperGetMv( "MV_CMXML24" , .F. , "" ,  ) == "N"  //GetMv("MV_CMXML24") == "N"
					If !lJob
						MsgStop("NFe com problemas, rotina Cancelada!","COMMI010")
						Return
					Else
						ConOut(Replicate("=",80))
						ConOut("ReadXML Error:")
						ConOut("Arquivo: " +cFile)
						ConOut("NFe com problemas, rotina Cancelada!" +SDS->(DS_DOC+"/"+DS_SERIE);
							+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +".")
						ConOut(Replicate("=",80))
					EndIf
					U_XmlMail("NFe com problemas, rotina Cancelada!","NFe com problemas, rotina Cancelada!",cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote) //para que seja enviado um arquivo em anexo o arquivo deve estar dentro da pasta protheus_data
					Return
				EndIf
			EndIf
		Else //lFound
			cTextoErro :="ReadXML Error:"+ENTER
			cTextoErro +="Arquivo: " +cFile+ENTER
			cTextoErro +="Ocorrencia: ID de NFe ja registrado na NF " +SDS->(DS_DOC+"/"+DS_SERIE)+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +"."+ENTER

			//-- Move arquivo para pasta dos erros
			cArqTXT := cStartPath+cFile
			//copia o arquivo antes da transacao
			cNomNovArq  := cStartError+cFile
			If MsErase(cNomNovArq)
				frename(cNomNovArq,cStartPath+_cChave+'.xml' )
				cNomNovArq  := cStartPath+_cChave+'.xml'
				__CopyFile(cArqTXT,cNomNovArq)
				//ENVIA E-MAIL
				U_XmlMail("ReadXML Error:",cTextoErro,cEmailAdm,cEmailErro,cNomNovArq,_cConta,_cSenha ,lJob,lWeb,lLote)
				FErase(cStartPath+cFile)
				If MsErase(cPathR)
					//__CopyFile(cArqTXT,cNomNovArq)
					FErase(cPathR)
				EndIf
			EndIf


			If lJob
				ConOut(Replicate("=",80))
				ConOut("ReadXML Error:")
				ConOut("Arquivo: " +cFile)
				ConOut("Ocorrencia: ID de NFe ja registrado na NF " +SDS->(DS_DOC+"/"+DS_SERIE);
					+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +".")
				ConOut(Replicate("=",80))
			Else
				If !lLote
					Aviso("Atenção",cTextoErro,{"OK"},2,"ReadXML")
				EndIf
				//para que seja enviado um arquivo em anexo o arquivo deve estar dentro da pasta protheus_data
			EndIf
			lProces := .F.
		EndIf

		//-- Se ID valido
		//-- Extrai tag _InfNfe:_Det
		If lProces
			If ValType(oXml:_InfNfe:_Det) == "O"
				aItens := {oXml:_InfNfe:_Det}
			ElseIf ValType(oXml:_InfNfe:_Det) == "U"

				cTextoErro :="ReadXML Error:"+ENTER
				cTextoErro +="Arquivo: " +cFile+ENTER
				cTextoErro +="Ocorrencia: tag _InfNfe:_Det nao localizada."+ENTER

				//-- Move arquivo para pasta dos erros
				cArqTXT := cStartPath+cFile
				//copia o arquivo antes da transacao
				cNomNovArq  := cStartError+cFile
				If MsErase(cNomNovArq)
					frename(cNomNovArq,cStartPath+_cChave+'.xml' )
					cNomNovArq  := cStartPath+_cChave+'.xml'
					//ENVIA E-MAIL
					//U_XmlMail(cAssunto,cTexto,cPara,cCC,cArquivo) //para que seja enviado um arquivo em anexo o arquivo deve estar dentro da pasta protheus_data
					U_XmlMail('Importacao XML NFe entrada com Erros',cTextoErro,cEmailErro,cEmailAdm,cNomNovArq,_cConta,_cSenha ,lJob,lWeb,lLote)
					__CopyFile(cArqTXT,cNomNovArq)
					FErase(cStartPath+cFile)
				EndIf
				If lJob
					ConOut(Replicate("=",80))
					ConOut("ReadXML Error:")
					ConOut("Arquivo: " +cFile)
					ConOut("Ocorrencia: tag _InfNfe:_Det nao localizada.")
					ConOut(Replicate("=",80))
				Else
					Aviso("Erro","Tag _InfNfe:_Det nao localizada.",{"OK"},2,"ReadXML")
				EndIf
				lProces := .F.
			Else
				aItens := oXml:_InfNfe:_Det
			EndIf
		EndIf

		//-- Se tag _InfNfe:_Det valida
		//-- Extrai CGC do fornecedor/cliente	cVerLay := Alltrim(oFullXML:_NFEPROC:_VERSAO:TEXT)//	Iif(ValType("opNF:_InfNfe:_versao")<>"U",oXml:_InfNfe:_versao:text ,"")
		If lProces
			If cVerLay >= "3.10" //finNFe: Finalidade da NF-e: 1=NF-e Normal; 2=NF-e Complementar; 3=NF-e Ajuste; 4=Devolução de mercadoria
				If AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "1"
					cTipoNF := "N"
				ElseIf AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "2"
					cTipoNF := "C"
				ElseIf AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "3"
				ElseIf AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "4"
					cTipoNF := "D"
				Else
					//-- Valida o tipo da nf
					For nX := 1 To Len(aItens)
						If aItens[nX]:_PROD:_CFOP:TEXT $ cNFECFAP
							cTipoNF := "O"
						ElseIf aItens[nX]:_PROD:_CFOP:TEXT $ cNFECFBN
							cTipoNF := "B"
						ElseIf aItens[nX]:_PROD:_CFOP:TEXT $ cNFECFDV
							cTipoNF := "D"
						EndIf
						If cTipoNF <> "N"
							Exit
						EndIf
					Next nX
				EndIf
			Else //finNFe: Finalidade da NF-e: 1=NF-e Normal; 2=NF-e Complementar; 3=NF-e Ajuste; 4=Devolução de mercadoria
				If AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "1" //NF-e normal = 1
					cTipoNF := "N"
				ElseIf AllTrim(oXml:_InfNfe:_Ide:_finNFe:Text) == "2" //Devolução de Mercadoria = 4.
					cTipoNF := "D"
				Else
					cTipoNF := ""//  b
					lProces := .F.
				EndIf
			EndIf

			If Empty(cTipoNF)
				lProces := .F.
			EndIF
		EndIf
		If cTipoNF == "D" .And. _cTpNF == "0" //0-entrada / 1-saída
			lProces := .F.
			cDoc    := StrZero(Val(AllTrim(oXml:_InfNfe:_Ide:_nNF:Text)),TamSx3("F1_DOC")[1])
			cSerie  := PadR(oXml:_InfNfe:_Ide:_Serie:Text,TamSX3("F1_SERIE")[1])
			Aviso("Atenção","A NF-e: "+cDoc+" Serie:"+cSerie+" é uma nota de devolução emitida pelo Fornecedor, em nome da empresa. Verifique",{"Voltar"})
		EndIf
		//-- Se tag CGC valida
		//-- Busca fornecedor/cliente na base
		If lProces
			cTabEmit := If(cTipoNF $ "N|C","SA2","SA1")
			cCampoCGC:= Iif(cTabEmit== "SA2","A2_CGC","A1_CGC")
			cCampoBLQ:= Iif(cTabEmit== "SA2","A2_MSBLQL","A1_MSBLQL")
			_aFornec := {}
			DbSelectArea(cTabEmit)
			(cTabEmit)->(dbSetOrder(3))
			If (cTabEmit)->(dbSeek(xFilial(cTabEmit)+cCGC))
				While (cTabEmit)->(!Eof()) .and.  cCGC == (cTabEmit)->&(cCampoCGC)
					If (cTabEmit)->&(cCampoBLQ) <> "1"  //.And. Empty(cCodigo)
						cCodigo := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_COD")
						cLoja   := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_LOJA")
						cNome   := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_NOME")
						cRazao  := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_NREDUZ")

						AaDd(_aFornec,{cCodigo,cLoja,cNome,cRazao,cCGC})
					EndIf
					(cTabEmit)->(DbSkip())
				End
				If Len(_aFornec)> 1
					aRet := U_SDSSELFOR(_aFornec,cTabEmit)
					cCodigo := aRet[1]
					cLoja   := aRet[2]
				EndIf
			Else
				If lJob
					lProces := .F.
				Else
					Aviso("Atenção",If(cTabEmit == "SA2","Fornecedor","Cliente")+" de CNJP/CPF " +cCGC +" - "+cxNome+" não encontrado .",{"Ok"})
					lProces := .F.
					//Aviso("Erro",If(cTipoNF == "N","Fornecedor","Cliente") +" de CNJP/CPF numero " +cCGC +" inexistente na base.",{"OK"},2,"ReadXML")
					/*
					If Aviso("Atenção",If(cTabEmit == "SA2","Fornecedor","Cliente")+" de CNJP/CPF " +cCGC +" - "+cxNome+" não encontrado . Deseja Incluir? ",{"Sim","Não"})==1
						U_SDSINCSA2(oXml:_INFNFE:_EMIT,cTabEmit)
						DbSelectArea(cTabEmit)
						(cTabEmit)->(dbSetOrder(3))
						If (cTabEmit)->(dbSeek(xFilial(cTabEmit)+cCGC))
							While (cTabEmit)->(!Eof()) .and.  cCGC == (cTabEmit)->&(cCampoCGC)
								If (cTabEmit)->&(cCampoBLQ) <> "1"  .And. Empty(cCodigo)
									cCodigo := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_COD")
									cLoja   := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_LOJA")
									lProces := .t.
								EndIf
								(cTabEmit)->(DbSkip())
							End
						Else
							lProces := .F.
						EndIf
					Else
						lProces := .F.
					EndIf
					*/
				EndIf

				If !lProces
					//-- Move arquivo para pasta dos erros
					cArqTXT := cStartPath+cFile
					//copia o arquivo antes da transacao
					cNomNovArq  := cStartError+cFile
					If MsErase(cNomNovArq)
						frename(cNomNovArq,cStartPath+_cChave+'.xml' )
						cNomNovArq  := cStartPath+_cChave+'.xml'
						//ENVIA E-MAIL
						U_XmlMail('Importacao XML NFe entrada com Erros',cTextoErro,cEmailErro,cEmailAdm,cNomNovArq,_cConta,_cSenha ,lJob,lWeb,lLote)
						__CopyFile(cArqTXT,cNomNovArq)
						FErase(cStartPath+cFile)
					EndIf

					lProces := .F.
				EndIF
			EndIf
		EndIf

		//-- Se fornecedor/cliente validado
		//-- Processa cabeçalho e itens
		If lProces

			cDoc    := StrZero(Val(AllTrim(oXml:_InfNfe:_Ide:_nNF:Text)),TamSx3("F1_DOC")[1])
			cSerie  := PadR(oXml:_InfNfe:_Ide:_Serie:Text,TamSX3("F1_SERIE")[1])
			cEmissao:= ""
			_cMensag:= ""

			If cVerLay == "3.10" .Or. cVerLay == "4.00"//ALLTRIM(VALTYPE("oXML:_INFNFE:_IDE:_DEMI:TEXT"))=="C"   //dhEmi
				cEmissao:= Substr(StrTran(AllTrim(oXml:_INFNFE:_IDE:_DHEMI:TEXT),"-",""),1,8)
			ElseIf cVerLay == "2.00"
				cEmissao:= StrTran(AllTrim(oXml:_INFNFE:_IDE:_DEMI:TEXT),"-","")
			EndIf
			_cArquivo:= Iif(!Empty(_cChave),_cChave+".xml",AllTrim(cFile))

			If XmlChildEx(oXml:_InfNfe:_Transp,"_ModFrete") # NIL

				If AllTrim(oXml:_InfNfe:_Transp:_ModFrete:Text) == "0"
					cTipoFrete := "C"
				ElseIf AllTrim(oXml:_InfNfe:_Transp:_ModFrete:Text) == "1"
					cTipoFrete := "F"
				ElseIf AllTrim(oXml:_InfNfe:_Transp:_ModFrete:Text) == "2"
					cTipoFrete := "T"
				ElseIf AllTrim(oXml:_InfNfe:_Transp:_ModFrete:Text) == "3"
					cTipoFrete := "S"
				EndIf
			EndIf

			//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			//³ Prepara o Array aEspVol para gravar os campos Vol/Esp ³
			//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			aAdd(aEspVol,{"DS_ESPECI1",""})
			aAdd(aEspVol,{"DS_ESPECI2",""})
			aAdd(aEspVol,{"DS_ESPECI3",""})
			aAdd(aEspVol,{"DS_ESPECI4",""})
			aAdd(aEspVol,{"DS_VOLUME1",0})
			aAdd(aEspVol,{"DS_VOLUME2",0})
			aAdd(aEspVol,{"DS_VOLUME3",0})
			aAdd(aEspVol,{"DS_VOLUME4",0})

			If ValType(XmlChildEx(oXml:_InfNFe,"_TRANSP")) == "O"
				If ValType(XmlChildEx(oXml:_InfNFe:_Transp,"_TRANSPORTA")) == "O"
					If ValType(XmlChildEx(oXml:_InfNFe:_Transp:_Transporta,"_CPF")) == "O"
						cCNPJTran := oXml:_InfNfe:_Transp:_Transporta:_CPF:Text
					ElseIf ValType(XmlChildEx(oXml:_InfNFe:_Transp:_Transporta,"_CNPJ")) == "O"
						cCNPJTran := oXml:_InfNfe:_Transp:_Transporta:_CNPJ:Text
					EndIf
					If !Empty(cCNPJTran)
						SA4->(dbSetOrder(3))
						If SA4->(dbSeek(xFilial("SA4")+cCNPJTran))
							cCodTransp := SA4->A4_COD
						EndIf
					EndIf
				EndIf
				If ValType(XmlChildEx(oXml:_InfNFe:_Transp,"_VEICTRANSP")) == "O"
					If ValType(XmlChildEx(oXml:_InfNFe:_Transp:_VeicTransp,"_PLACA")) == "O"
						cPlacaTran := oXml:_InfNFe:_Transp:_VeicTransp:_Placa:Text
					EndIf
				EndIf
				If ValType(XmlChildEx(oXml:_InfNFe:_Transp,"_VOL")) == "O"
					aQtdVol := {oXml:_InfNfe:_Transp:_Vol}
				ElseIf ValType(XmlChildEx(oXml:_InfNFe:_Transp,"_VOL")) == "A"
					aQtdVol := oXml:_InfNfe:_Transp:_Vol
				EndIf
				For nX := 1 To Len(aQtdVol)
					If ValType(XmlChildEx(aQtdVol[nX],"_PESOB")) == "O"
						nPesoBruto += Val(aQtdVol[nX]:_PESOB:TEXT)
					EndIf
					If ValType(XmlChildEx(aQtdVol[nX],"_PESOL")) == "O"
						nPesoLiq += Val(aQtdVol[nX]:_PESOL:TEXT)
					EndIf
					If nX <= 4
						If ValType(XmlChildEx(aQtdVol[nX],"_ESP")) == "O"
							aEspVol[nX][2] := aQtdVol[nX]:_Esp:TEXT
						EndIf
						If ValType(XmlChildEx(aQtdVol[nX],"_QVOL")) == "O"
							aEspVol[nX+4][2] := Val(aQtdVol[nX]:_QVol:TEXT)
						EndIf
					EndIf
				Next nX
			EndIf

			If XmlChildEx(oXml:_InfNFe,"_INFADIC") # NIL   //oXml:_InfNFe
				If XmlChildEx(oXml:_InfNFe:_INFADIC,"_INFCPL") # NIL
					_cMensag:=alltrim(oXml:_InfNFe:_INFADIC:_INFCPL:TEXT)
				EndIf
			Endif

			c2StartPath	:= Trim(cStartLido)+AllTrim(Str(Year(Stod(cEmissao))))+"\"
			c3StartPath	:= Trim(c2StartPath)+AllTrim(Str(Month(Stod(cEmissao))))+"\"	//MES
			MakeDir(c2StartPath) //CRIA DIRETOTIO ANO
			MakeDir(c3StartPath) //CRIA DIRETOTIO MES

			//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			//³ Grava os Dados do Cabecalho - SDS  ³
			//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			DbSelectArea("SDS")
			aHeadSDS := {}
			AADD(aHeadSDS,{{"DS_FILIAL"	,_cFilSDS													     	},; //Filial
			{"DS_CNPJ"		,cCGC																				},; //CGC
			{"DS_DOC"		,cDoc 																				},; //Numero do Documento
			{"DS_SERIE"		,cSerie 																			},; //Serie
			{"DS_FORNEC"	,cCodigo																			},; //Fornecedor
			{"DS_LOJA"		,cLoja 																				},; //Loja do Fornecedor
			{"DS_EMISSA"	,StoD(cEmissao)															   			},; //Data de Emissão
			{"DS_EST"		,oXml:_INFNFE:_EMIT:_ENDEREMIT:_UF:TEXT												},; //Estado de emissao da NF
			{"DS_TIPO"		,cTipoNF 																	 		},; //Tipo da Nota ///pertence("NDIPBC")                                                                                                              
			{"DS_FORMUL"	,"N" 																		 		},; //Formulario proprio
			{"DS_DTDIGI"	,dDataBase 																	 		},; //Dtda de digitaçao
			{"DS_ESPECI"	,"SPED"																		  		},; //Especie
			{"DS_ARQUIVO"	,AllTrim(_cArquivo)															   		},; //Arquivo importado
			{"DS_STATUS"	," "																		   		},; //Status
			{"DS_CHAVENF"	,AllTrim(_cChave)																	},; //Chave de Acesso da NF
			{"DS_VERSAO"	,cVerLay															   				},; //Versão
			{"DS_USERIMP"	,Iif(!Empty(cUserName),cUserName,"JOB" ) 											},; //Usuario na importacao
			{"DS_DATAIMP"	,dDataBase																			},; //Data importacao do XML
			{"DS_FRETE"		,Val(oXml:_INFNFE:_TOTAL:_ICMSTOT:_vFrete:TEXT)								 		},; //Valor Frete
			{"DS_SEGURO"	,Val(oXml:_INFNFE:_TOTAL:_ICMSTOT:_vSeg:TEXT)										},; //Valor Seguro
			{"DS_DESPESA"	,Val(oXml:_INFNFE:_TOTAL:_ICMSTOT:_vOutro:TEXT)										},; //Valor Desconto
			{"DS_DESCONTO"	,Val(oXml:_INFNFE:_TOTAL:_ICMSTOT:_vDesc:TEXT)										},; //Valor Desconto
			{"DS_VALMERC"	,Val(oXml:_INFNFE:_TOTAL:_ICMSTOT:_vProd:TEXT)										},; //Valor Mercadoria
			{"DS_TPFRETE"	,cTipoFrete																			},; //Tipo de Frete
			{"DS_TRANSP"	,cCodTransp																			},; //Codigo da Transportadora
			{"DS_PLACA"		,cPlacaTran																			},; //Placa
			{"DS_PLIQUI"	,nPesoLiq																			},; //Peso Liquido
			{"DS_PBRUTO"	,nPesoBruto																			},; //Peso Bruto
			{"DS_ESPECI1"	,cValToChar(aEspVol[1][2])															},; //Especie1
			{"DS_VOLUME1"	,aEspVol[5][2]																		},; //Volume1
			{"DS_ESPECI2"	,cValToChar(aEspVol[2][2])															},; //Especie2
			{"DS_VOLUME2"	,aEspVol[6][2]																		},; //Volume2
			{"DS_ESPECI3"	,cValToChar(aEspVol[3][2])															},; //Especie3
			{"DS_VOLUME3"	,aEspVol[7][2]																		},; //Volume3
			{"DS_ESPECI4"	,cValToChar(aEspVol[4][2])															},; //Especie4
			{"DS_VOLUME4"	,aEspVol[8][2]																		},; //Volume4
			{"DS_HORAIMP"	,SubStr(Time(),1,5)																	}}) //Hora importacao XML

			If SDS->(FieldPos("DS_XNAT")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XNAT",_cnatOp})
			EndIf

			If SDS->(FieldPos("DS_XNOME")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XNOME",cxNome})
			EndIf
			If SDS->(FieldPos("DS_XFANT")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XFANT",cxFant})
			EndIf

			If SDS->(FieldPos("DS_XMOD")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XMOD","1"})
			EndIf

			If SDS->(FieldPos("DS_XOBSNF")) > 0 .And. !Empty(_cMensag)
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XOBSNF",_cMensag})
			EndIf

			aItemSDT := {}
			For nX := 1 To Len(aItens)

				cUnidXml := AllTrim(aItens[nX]:_Prod:_uCom:Text)
				cProduto := AllTrim(aItens[nX]:_Prod:_cProd:Text)
				cDscPrXml:= AllTrim(aItens[nX]:_PROD:_XPROD:TEXT)
				cNcmXml  := AllTrim(aItens[nx]:_PROD:_NCM:TEXT)
				cUnidade := AllTrim(aItens[nX]:_PROD:_UCOM:TEXT)
				cCFOPNF	 := AllTrim(aItens[nx]:_PROD:_CFOP:TEXT)
				cProduto2:= U_BUSCSB1(cTipoNF,cCodigo,cLoja,cProduto)
				nVICMST  := 0 
				If cTipoNF $ "C"
					If  ValType(XmlChildEx(aItens[nX],"_IMPOSTO")) == "O"
						If ValType(XmlChildEx(aItens[nX]:_IMPOSTO,"_ICMS")) == "O"
							If ValType(XmlChildEx(aItens[nX]:_IMPOSTO:_ICMS,"_ICMS10")) == "O"
								If ValType(XmlChildEx(aItens[nX]:_IMPOSTO:_ICMS:_ICMS10,"_VICMSST")) == "O"
									nVICMST  := Val(aItens[nX]:_IMPOSTO:_ICMS:_ICMS10:_VICMSST:TEXT) 
								EndIf	
							EndIf	
						ENDIF
					EndIF		
				EndIf	
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³ Verifica se existe a Tag para os valores de frete/seguro/despesa³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				nFretItem  := 0
				nDespItem  := 0
				nSegItem   := 0
				nDescItem  := 0
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_VFRETE")) == "O"
					nFretItem := Val(aItens[nX]:_Prod:_vFrete:Text)
				EndIf
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_VOUTRO")) == "O"
					nDespItem := Val(aItens[nX]:_Prod:_vOutro:Text)
				EndIf
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_VSEG")) == "O"
					nSegItem := Val(aItens[nX]:_Prod:_vSeg:Text)
				EndIf
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_VDESC")) == "O"
					nDescItem := Val(aItens[nX]:_Prod:_vDesc:Text)
				EndIf
				cCfop := 'N'
				If aItens[nX]:_PROD:_CFOP:TEXT $ cNFECFND
					cCfop:='S'
				EndIF

				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³ Verifica se existe a Tag para pedido de compra                  ³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_XPED")) == "O"
					cPedido := aItens[nX]:_Prod:_xPed:Text
					If Len(cPedido) > TamSx3("DT_PEDIDO")[1]
						cPedido := RIGHT(cPedido,TamSx3("DT_PEDIDO")[1])
					Else
						cPedido := PADR(cPedido,TamSx3("DT_PEDIDO")[1])
					EndIf
				EndIf
				If ValType(XmlChildEx(aItens[nX]:_Prod,"_NITEMPED")) == "O"
					cItemPed:= aItens[nX]:_Prod:_nItemPed:Text
					If Len(cItemPed) > TamSx3("DT_ITEMPC")[1]
						cItemPed := RIGHT(cItemPed,TamSx3("DT_ITEMPC")[1])
					Else
						cItemPed := PADL(cItemPed,TamSx3("DT_ITEMPC")[1],"0")
					EndIf
				EndIf
				If !Empty(cPedido) .And. !Empty(cItemPed)
					DbSelectArea("SC7")
					DbSetOrder(1)
					If MsSeek(_cFilSC7+cPedido+cItemPed)
						If	SC7->C7_FORNECE == cCodigo .And. SC7->C7_LOJA == cLoja .And.;
								SC7->C7_PRODUTO == cProduto .And.;
								(SC7->C7_QUANT - SC7->C7_QUJE - SC7->C7_QTDACLA) > 0 .And.;
								SC7->C7_ENCER != "E" .And. SC7->C7_RESIDUO != "S"
							lProces := .T.
						Else
							cPedido := Space(TamSx3("DT_PEDIDO")[1])
							cItemPed:= Space(TamSx3("DT_ITEMPC")[1])
						EndIf
					Else
						lProces := .F.
						cPedido := Space(TamSx3("DT_PEDIDO")[1])
						cItemPed:= Space(TamSx3("DT_ITEMPC")[1])
					EndIf
				Else
					cPedido := Space(TamSx3("DT_PEDIDO")[1])
					cItemPed:= Space(TamSx3("DT_ITEMPC")[1])
				EndIf

				If MV_PAR12 == 1  //"PrdXForn"

					If Empty(cProduto2)//Else
						If lJob
							ConOut(Replicate("=",80))
							ConOut("ReadXML Error:")
							ConOut("Arquivo: " +cFile)
							ConOut("Ocorrencia: " +If(cTipoNF == "N","fornecedor ","cliente ") +cCodigo +"/" +cLoja;
								+" sem cadastro de Produto X " +If(cTipoNF == "N","Fornecedor","Cliente");
								+" para o codigo " +cProduto +".")
							ConOut(Replicate("=",80))
						Else
							If _nRetAv <> 3
								If !lLote
									_nRetAv := Aviso("Erro",If(cTipoNF == "N","Fornecedor ","Cliente ") +cCodigo +"/" +cLoja;
										+" sem cadastro de Produto X " +If(cTipoNF == "N","Fornecedor","Cliente");
										+" para o código " +cProduto +' - '+cDscPrXml+". Deseja incluir?",{"Sim","Não","Não p/Todos"},2,"ReadXML")
								Else
									_nRetAv := 3
								EndIf

								If _nRetAv == 1//MsgYesNo('Atencao Produto '+cProduto+' Não Encontrado na Amarraçâo Prod. x Fornecedor, Deseja incluir?' )
									cProduto2 := CriaVar("DT_COD")//cProduto+Space(15-Len(cProduto))
									U_SDTSA5(cCodigo,cLoja,cProduto,cProduto2,.T.,cDscPrXml,cNcmXml,cTipoNF,cUnidXml)
									cProduto2 := U_BUSCSB1(cTipoNF,cCodigo,cLoja,cProduto)
								EndIf
							Else
								cProduto2 := CriaVar("DT_COD")
							EndIf
						EndIf
					EndIf


				ElseIf	MV_PAR12 == 2//"Produto"

					U_SDSINCSB1(cProduto,cProduto2,cDscPrXml,cNcmXml,cUnidade,cCodigo,cLoja)				//SDSINCSB1(cProduto,cProdSis,cDscPrXml,cNcmXml,cUnidade,cCodigo,cLoja)
					cProduto2 := U_BUSCSB1(cTipoNF,cCodigo,cLoja,cProduto)
				ElseIf MV_PAR12 == 3//"Nenhum"
					cProduto2 := CriaVar("DT_COD")
				EndIf

				DbSelectArea("SB1")
				SB1->(dbSetOrder(1))
				nQuant   := Val(aItens[nX]:_Prod:_qCom:Text)
				nxQuant  := nQuant
				nPrecUni := Round(Val(aItens[nX]:_Prod:_vUnCom:Text),TamSX3("DT_VUNIT")[2])
				cUnid1   := ""
				cUnid2   := ""
				If !Empty(cProduto2)
					SB1->(dbSeek(_cFilSB1+cProduto2))
					cUnid1   := GetAdvFVal("SB1","B1_UM",_cFilSB1 + cProduto2,1)		//Posicione("SB1",1,_cFilSB1+cProduto2,"B1_UM")
					cUnid2   := GetAdvFVal("SB1","B1_SEGUM",_cFilSB1 + cProduto2,1)	//Posicione("SB1",1,_cFilSB1+cProduto2,"B1_SEGUM")
					cNCMSis  := GetAdvFVal("SB1","B1_POSIPI",_cFilSB1 + cProduto2,1) //SB1->B1_POSIPI
				EndIf
				nQuant2  := Val(aItens[nX]:_Prod:_qCom:Text)
				nPrecTot := Val(aItens[nX]:_Prod:_vProd:Text)
				If cTipoNF == "N"
					DbSelectArea("SA5")
					DbSetOrder(14)
					If SA5->(DbSeek(_cFilSA5+cCodigo+cLoja+cProduto2)) .And. SA5->A5_UMNFE == "2"
						DbSelectArea("SB1")
						SB1->(dbSetOrder(1))
						//SB1->(DbgoTop())
						If SB1->(dbSeek(_cFilSB1+cProduto2))
							nPrecUni := If(SB1->B1_TIPCONV == "M", (nPrecUni*SB1->B1_CONV), (nPrecUni/SB1->B1_CONV))
							nQuant := ConvUM(cProduto2,Val(aItens[nX]:_Prod:_qCom:Text),Val(aItens[nX]:_Prod:_qCom:Text),1)
						EndIf
					EndIf
				ElseIf cTipoNF $ "B*D"
					DbSelectArea("SA7")
					DbSetOrder(1)
					If SA7->(DbSeek(xFilial("SA7")+cCodigo+cLoja+cProduto2)) .And. SA7->A7_UMNFE == "2"
						nQuant := ConvUM(cProduto2,Val(aItens[nX]:_Prod:_qCom:Text),Val(aItens[nX]:_Prod:_qCom:Text),1)
						DbSelectArea("SB1")
						SB1->(dbSetOrder(1))
						//SB1->(DbgoTop())
						If SB1->(dbSeek(_cFilSB1+cProduto2))
							nPrecUni := If(SB1->B1_TIPCONV == "M", (nPrecUni*SB1->B1_CONV), (nPrecUni/SB1->B1_CONV))
						EndIf
					EndIf
				ElseIf cTipoNF $ "C"
				//aHeadSDS//DS_VALMERC
					If nPrecUni == 0 
						nPrecUni := nVICMST
					EndIf	
					If nPrecTot == 0
						nPrecTot := nVICMST
						nPosVlMerc := aScan(aHeadSDS[1],{|x| Alltrim(x[1]) == "DS_VALMERC"})
						If nPosVlMerc > 0 
							aHeadSDS[1][nPosVlMerc][2] += nPrecTot
						EndIF	
					EndIf	
				EndIf
				
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³ Dados dos Itens - SDT	   ³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				DbSelectArea("SDT")
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³  DADOS DO PRODUTO      ³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				AADD(aItemSDT,{{"DT_FILIAL" 	,_cFilSDT										},; //Filial
				{"DT_CNPJ"		,cCGC																},; //CGC
				{"DT_COD"		,cProduto2															},; //Codigo do produto
				{"DT_PRODFOR"	,aItens[nX]:_PROD:_CPROD:TEXT										},; //Cdgo do pduto do Fornecedor
				{"DT_DESCFOR"	,aItens[nX]:_PROD:_XPROD:TEXT										},; //Dcao do pduto do Fornecedor
				{"DT_ITEM"   	,PadL(aItens[nX]:_nItem:Text,TamSX3("D1_ITEM")[1],"0")				},; //Item
				{"DT_QUANT"  	,nQuant																},; //Qtde
				{"DT_VUNIT"		,nPrecUni															},; //Vlor Unitário
				{"DT_FORNEC"	,cCodigo															},; //Forncedor
				{"DT_LOJA"   	,cLoja																},; //Lja
				{"DT_DOC"    	,cDoc																},; //DocmTo
				{"DT_SERIE"		,cSerie							   									},; //Serie
				{"DT_VALFRE"	,nFretItem															},; //Valor Frete
				{"DT_DESPESA"	,nDespItem							   								},; //Valor Despesa
				{"DT_SEGURO"	,nSegItem								  							},; //Valor Seguro
				{"DT_VALDESC"	,nDescItem															},; //Valor Desconto
				{"DT_PEDIDO"	,cPedido							   								},; //Pedido
				{"DT_ITEMPC"	,cItemPed								  							},; //Item do pedido
				{"DT_TOTAL"		,nPrecTot															}}) //Vlor Total
				If lVldSdt
					aAdd(aItemSDT[nX],{"DT_CFOP"  , cCFOP}) // Confirma CFOP de Retorno de Beneficiamento 'S' ou 'N'
				EndIF
				If SDT->(FieldPos("DT_POSIPI")) > 0
					aAdd(aItemSDT[nX],{"DT_POSIPI" ,cNCMSis})
				EndIf
				If SDT->(FieldPos("DT_XPOSIPI")) > 0
					aAdd(aItemSDT[nX],{"DT_XPOSIPI" ,cNcmXml})
				EndIf
				If SDT->(FieldPos("DT_XCFOP")) > 0
					aAdd(aItemSDT[nX],{"DT_XCFOP" ,cCFOPNF})
				EndIf

				If SDT->(FieldPos("DT_XQUANT")) > 0
					aAdd(aItemSDT[nX],{"DT_XQUANT" ,nxQuant})
				EndIf

				If SDT->(FieldPos("DT_XUM")) > 0
					aAdd(aItemSDT[nX],{"DT_XUM" ,cUnidXml})
				EndIf

				If SDT->(FieldPos("DT_UM")) > 0
					aAdd(aItemSDT[nX],{"DT_UM" ,cUnid1})
				EndIf
				If SDT->(FieldPos("DT_QTSEGUM")) > 0 .And. !Empty(cUnid2)
					If SDT->(FieldPos("DT_SEGUM")) > 0
						aAdd(aItemSDT[nX],{"DT_SEGUM" 	,cUnid2})
						aAdd(aItemSDT[nX],{"DT_QTSEGUM" ,nQuant2})
					EndIf
				EndIf
			Next nX

			If !Empty(aItemSDT) .And. !Empty(aHeadSDS)
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³Grava os dados do cabeçalho e itens da nota importada do XML³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				Begin Transaction

					aHeadSDS:=aHeadSDS[1]
					//--Grava cabeçalho
					RecLock("SDS",.T.)
					For nX:=1	To Len(aHeadSDS)
						SDS->&(aHeadSDS[nX][1]):= aHeadSDS[nX][2]
					Next
					dbCommit()
					MsUnlock()
					//--Grava Itens
					lErroSDS := .F.
					For nX:=1 To Len(aItemSDT)
						RecLock("SDT",.T.)
						For nY:=1 To Len(aItemSDT[nX])
							If Alltrim(aItemSDT[nX][nY][1]) == "DT_COD" .And. !lErroSDS
								If Empty(aItemSDT[nX][nY][2])
									lErroSDS  := .T.
								EndIf
							EndIf
							SDT->&(aItemSDT[nX][nY][1]):= aItemSDT[nX][nY][2]
						Next
						dbCommit()
						MsUnlock()
					Next
					_nRecSDS := SDS->(RecNo())
					DbSelectArea("SF1")
					dbSetOrder(1)  //F1_FILIAL+F1_DOC+F1_SERIE+F1_FORNECE+F1_LOJA+F1_TIPO
					//DbGoTop()
					If DbSeek(xFilial("SF1")+SDS->(DS_DOC+DS_SERIE+SDS->DS_FORNEC+DS_LOJA))
						RecLock("SDS",.F.)
						If lStatus
							If _lUsaTSS
								aStatus := U_COMXCHV(_cChave,.t.,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXml:_InfNfe:_Id:Text),44),cIdEnt,lJob)
								SDS->DS_STATUS := "X"
								SDS->DS_DOCLOG :=  cValToChar(aStatus[2])
								SDS->DS_OK	   := ""
								If !lLote
									Aviso("Atenção","A NF-e: "+SDS->(DS_DOC+" Serie:"+DS_SERIE)+" consta na base da SEFAZ com a seguinte situação: "+aStatus[2],{"Voltar"})
								EndIf
							EndIf
						Else
							SDS->DS_STATUS := "P"
							SDS->DS_OK     := ""
						EndIf
						MsUnlock("SDS")
					Else
						If lStatus
							If _lUsaTSS
								aStatus := U_COMXCHV(_cChave,.t.,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXml:_InfNfe:_Id:Text),44),cIdEnt,lJob)
								RecLock("SDS",.F.)
								SDS->DS_STATUS := "X"
								SDS->DS_DOCLOG :=  cValToChar(aStatus[2])
								SDS->DS_OK	   := ""
								MsUnlock("SDS")
							Else
								aStatus := {.f.,"TSS não Configurado. Sem consulta de Chave de NF-e junto a SEFAZ"}
							EndIf
						Else
							If lErroSDS
								RecLock("SDS",.F.)
								SDS->DS_STATUS :="E"
								SDS->DS_DOCLOG := "Nota Fiscal com itens sem amarração Produto x Fornecedor"
								SDS->DS_OK	   := ""
								MsUnlock("SDS")
							Else
								If Empty(SDS->DS_STATUS) .And. cCMXML15  <> "N" //SuperGetMv( "MV_CMXML15" , .F. , "" ,  ) <> "N"  //GetMv("MV_CMXML15") 
									SDSMANUT("SDS",0,6," - Gerar Pre Nota",lLote)
								EndIf
							EndIf
						EndIf
					EndIf

					cArqTXT := cStartPath+cFile
					//copia o arquivo antes da transacao
					cNomNovArq  := c3StartPath+cFile
					If MsErase(cNomNovArq)
						frename(cNomNovArq , c3StartPath+_cChave+".xml" )
						cNomNovArq  := c3StartPath+_cChave+".xml"
						__CopyFile(cArqTXT,cNomNovArq)
						FErase(cStartPath+cFile)
					EndIf

				End Transaction

			Else
				//-- Move arquivo para pasta dos erros
				cArqTXT := cStartPath+cFile
				//copia o arquivo antes da transacao
				cNomNovArq  := cStartError+cFile
				If MsErase(cNomNovArq)
					frename(cNomNovArq,cStartPath+_cChave+'.xml' )
					cNomNovArq  := cStartPath+_cChave+'.xml'
					__CopyFile(cArqTXT,cNomNovArq)
					FErase(cStartPath+cFile)
				EndIf
			EndIf
		EndIf
	EndIf

//RestArea(aAreaSDS)
//RestArea(aAreaSDT)
	DbSelectArea("SDS")
	DbGoto(_nRecSDS)

Return lProces

/*
Static Function SDSMANSA2(cTab,cCodigo,cLoja)
	Local aAreaSa1 := SA1->(GetArea())
	Local aAreaSa2 := SA2->(GetArea())
	If cTab == "SA1"
		DbSelectArea("SA1")
		DbSetOrder(1)
		If DbSeek(xFilial("SA1")+cCodigo+cLoja)
			AxAltera(cTab, SA1->(RecNo()), 4)
		EndIf
	ElseIf cTab == "SA2"
		DbSelectArea("SA2")
		DbSetOrder(1)
		If DbSeek(xFilial("SA2")+cCodigo+cLoja)
			AxAltera(cTab, SA2->(RecNo()), 4)
		EndIf
	EndIf
	RestArea(aAreaSa1)
	RestArea(aAreaSa2)
Return
*/

Static Function COMXMLMARK(cMark,nTipo,lInverte,lAvGrl)
	Local __aAreaMark := SDS->(GetArea())

	If nTipo == 1

		RecLock( "SDS", .F. )
		If IsMark("DS_OK",cMarca,lInverte)
			SDS->DS_OK := ""
			_nMarc -= 1
		Else
			SDS->DS_OK := cMarca
			_nMarc += 1
		EndIf
		MSUNLOCK()

	ElseIf nTipo == 2 .or. nTipo == 3 .or. nTipo == 4
		DbSelectArea("SDS")
		DbGoTop()
		While SDS->(!Eof())
			RecLock( "SDS", .F. )
			If nTipo == 2
				SDS->DS_OK := cMarca
				_nMarc += 1
			ElseIf nTipo == 3
				SDS->DS_OK := ""
				_nMarc -= 1
			ElseIf nTipo == 4
				If IsMark("DS_OK",cMarca,lInverte)
					SDS->DS_OK := ""
					_nMarc -= 1
				Else
					SDS->DS_OK := cMarca
					_nMarc += 1
				EndIf
			EndIf
			MSUNLOCK()
			SDS->(DbSkip())
		End
	EndIf
	RestArea(__aAreaMark)
Return

Static Function GetRodape(clCodFor,clLoja,clNota,clSerie,clTab1)
	Local alNFe 	:= {}

	dbSelectArea(clTab1)
	dbSetOrder(1)
	&(clTab1)->(dbGoTop())
	If dbSeek(xFilial(clTab1)+clNota+clSerie+clCodFor+clLoja)
		aAdd(alNFe, &(clTab1+"->DS_STATUS"  ))	//1
		aAdd(alNFe, &(clTab1+"->DS_ARQUIVO" ))	//2
		aAdd(alNFe, &(clTab1+"->DS_USERIMP" ))	//3
		aAdd(alNFe, &(clTab1+"->DS_DATAIMP" ))	//4
		aAdd(alNFe, &(clTab1+"->DS_HORAIMP" ))	//5
		aAdd(alNFe, &(clTab1+"->DS_CHAVENF" ))	//6
		aAdd(alNFe, &(clTab1+"->DS_VERSAO" ))	//7
		aAdd(alNFe, &(clTab1+"->DS_USERPRE" ))	//8
		aAdd(alNFe, &(clTab1+"->DS_DATAPRE" ))	//9
		aAdd(alNFe, &(clTab1+"->DS_HORAPRE" ))	//10
		If SDS->(FieldPos("DS_VALMERC")) > 0
			aAdd(alNFe, &(clTab1+"->DS_VALMERC" ))	//11
			aAdd(alNFe, &(clTab1+"->DS_DESPESA" ))	//12
			aAdd(alNFe, &(clTab1+"->DS_FRETE"   ))	//13
			aAdd(alNFe, &(clTab1+"->DS_SEGURO"  ))	//14
			aAdd(alNFe, &(clTab1+"->DS_DESCONT" ))	//15
			aAdd(alNFe, &(clTab1+"->(DS_VALMERC+DS_DESPESA+DS_FRETE+DS_SEGURO-DS_DESCONT)"))//16
			aAdd(alNFe, &(clTab1+"->DS_DOCLOG"  ))	//17
			aAdd(alNFe, &(clTab1+"->DS_TRANSP"  ))	//18
			aAdd(alNFe, &(clTab1+"->DS_PBRUTO"  ))	//19
			aAdd(alNFe, &(clTab1+"->DS_PLIQUI"  ))	//20
			aAdd(alNFe, &(clTab1+"->DS_ESPECI1"))	//21
			aAdd(alNFe, &(clTab1+"->DS_ESPECI2"))	//22
			aAdd(alNFe, &(clTab1+"->DS_ESPECI3"))	//23
			aAdd(alNFe, &(clTab1+"->DS_ESPECI4"))	//24
			aAdd(alNFe, &(clTab1+"->DS_VOLUME1"))	//25
			aAdd(alNFe, &(clTab1+"->DS_VOLUME2"))	//26
			aAdd(alNFe, &(clTab1+"->DS_VOLUME3"))	//27
			aAdd(alNFe, &(clTab1+"->DS_VOLUME4"))	//28
			aAdd(alNFe, &(clTab1+"->DS_PLACA"  ))	//29
			aAdd(alNFe, &(clTab1+"->DS_TPFRETE"))	//30
			If SDS->(FieldPos("DS_XOBSNF")) > 0
				aAdd(alNFe, &(clTab1+"->DS_XOBSNF")) //31
			EndIf
		EndIf
	EndIf

Return alNFe


/*ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
±±³Fun‡…o    | ProcPCxNFe ³Autor ³ Demetrio Fontes De Los Rios |Data ³ 30/10/09 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
±±³Descri‡ao | Funcao procura possiveis pedidos de compra relacionados a NF     ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Parametros³ clCodFor  = Cod. Fornec./Cli.                                    ³±±
±±³          | clLoja    = Loja                                                 ³±±
±±³          | clNota    = Num. Nota                                            ³±±
±±³          | clSerie   = Serie da Nota                                        ³±±
±±³          | alItens   = array contendo os itens da nota fiscal               ³±±
±±³          | clItem    = Item selecionado                                     ³±±
±±³          | cTipo     = Tipo da nota - Entrada ou devolucao                  ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Retorno   ³ alItens  = array com os itens atualizados                        ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³ Uso      ³ SelePed	                                                        ³±±
±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ*/
Static Function ProcPCxNFe(clCodFor,clLoja,clNota,clSerie,cTipo,lPedDoc)
Local clArqSQL    := GetNextAlias()
Local aAreaSB1    := SB1->(GetArea())
Local clQuery 	  := ""
Local nRecSDT	  := 0
Local lRet		  := .F.
Local lA140IPed   := ExistBlock("A140IPED")
Local aCampos	  := {}
Local nX		  := 0

Private aCols  	  := aClone(oBrw:aCols)
Private aHeader   := aClone(oBrw:aHeader)
Private n 		  := oBrw:NAT

Default lPedDoc	  := .F.

	If cTipo == "N"
		If !lPedDoc
			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// |  MONTA QUERY   |
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			clQuery += " SELECT C7_NUM, C7_ITEM, C7_QUANT, C7_PRECO, C7_TOTAL, C7_QTDACLA, C7_EMISSAO, C7_CONAPRO "
			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// |  Ponto de entrada utilizado para adicionar campos na interface de visualização de pedidos  |
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			If lA140IPed
			aCampos := ExecBlock("A140IPED",.F.,.F.,{1,{},{}})
				If ValType(aCampos[1]) == "A"
					For nX:=1 to Len(aCampos[1])
					clQuery += " , " + aCampos[1][nX]
					Next nX
				EndIf
			EndIf
			clQuery += " FROM " + RetSqlName("SC7") + " SC7 "
			clQuery += " WHERE C7_FILIAL = '" + _cFilSC7 + "' AND D_E_L_E_T_ = '' "
			clQuery += " AND C7_FORNECE = '" + clCodFor + "' AND C7_LOJA = '" + clLoja + "' "
			clQuery += " AND C7_PRODUTO = '" + oBrw:aCols[n,GDFieldPos("DT_COD",aHeaderSDT)] + "' "
			clQuery += " AND (C7_QUANT - C7_QUJE - C7_QTDACLA) > 0"
			clQuery += " AND C7_ENCER = ' ' AND C7_RESIDUO <> 'S'"
			clQuery := ChangeQuery(clQuery)
			dbUseArea(.T., "TOPCONN", TCGenQry(,,clQuery),clArqSQL, .T., .T.)
		Else
			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// |  MONTA QUERY   |
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			clQuery += " SELECT DISTINCT C7_NUM, C7_EMISSAO, C7_CONAPRO"
			clQuery += " FROM " + RetSqlName("SC7") + " SC7 "
			clQuery += " WHERE C7_FILIAL = '" + _cFilSC7 + "' AND D_E_L_E_T_ = '' "
			clQuery += " AND C7_FORNECE = '" + clCodFor + "' AND C7_LOJA = '" + clLoja + "' "
			clQuery += " AND C7_ENCER = ' ' AND C7_RESIDUO <> 'S'"
			clQuery += " AND (C7_QUANT - C7_QUJE - C7_QTDACLA) > 0"
			clQuery += " ORDER BY C7_EMISSAO"
			clQuery := ChangeQuery(clQuery)
			dbUseArea(.T., "TOPCONN", TCGenQry(,,clQuery),clArqSQL, .T., .T.)
		EndIf
	
	dbSelectArea(clArqSQL)
	(clArqSQL)->(dbGoTop())
	
	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// |  VERIFICA SE ECONTROU PEDIDOS    |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		If (clArqSQL)->(!EOF()) // -> ENCONTROU PEDIDOS
			MarkBrwPC(clArqSQL,clCodFor,clLoja,clNota,clSerie,lPedDoc)
		Else
			Aviso("Atenção",("Não Foram encotrados Pedidos Item: "+oBrw:aCols[n,GDFieldPos("DT_ITEM",aHeaderSDT)]+"NF: "+clNota),{"Voltar"})
		EndIf
		(clArqSQL)->(dbCloseArea())
	ElseIf cTipo == "D"
	
		DbSelectArea("SB1")
		DbSetOrder(1)
		MsSeek(_cFilSB1+oBrw:aCols[n,GDFieldPos("DT_COD",aHeaderSDT)])
		If SDS->DS_TIPO == "D"
			lRet := F4NFORI(,,"M->DT_NFORI",clCodFor,clLoja,oBrw:aCols[n,GDFieldPos("DT_COD",aHeaderSDT)],"A140I",,@nRecSDT) .And. nRecSDT<>0 
			If lRet
				oBrw:aCols:= aCols
			EndIf
		ElseIf SDS->DS_TIPO == "C"
			lRet := F4COMPL(,,,clCodFor,clLoja,oBrw:aCols[n,GDFieldPos("DT_COD",aHeaderSDT)],"A140I",@nRecSDT,"M->DT_NFORI") .And. nRecSDT<>0
			If lRet
				oBrw:aCols:= aCols
			EndIf
		EndIf
	EndIf
	oBrw:aCols:= aCols
	RestArea(aAreaSB1)

Return


/*ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
±±³Fun‡…o    | MarkBrwPC  ³Autor ³ Demetrio Fontes De Los Rios |Data ³ 30/10/09 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
±±³Descri‡ao | Funcao responsavel por criat MsSelect/MarkBrowse para que o      ³±±
±±³          | usuario escolha os pedidos de compra referentes aos itens na NF  ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Parametros³ clArqSQL  = String com o nome da Tabela SQL                      ³±±
±±³          | alItem1   = Dados do item da nota fiscal                         ³±±
±±³          |          [1] - Cod. Produto                                      ³±±
±±³          |          [2] - Cod. Produto FOrnecedor                           ³±±
±±³          |          [3] - Quant. do item na Nf                              ³±±
±±³          |          [4] - Valor unitario                                    ³±±
±±³          | clCodFor  = Cod. Fornec./Cli.                                    ³±±
±±³          | clLoja    = Loja                                                 ³±±
±±³          | clNota    = Num. Nota                                            ³±±
±±³          | clSerie   = Serie da Nota                                        ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Retorno   ³ NIL                                                              ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³ Uso      ³ ProcPCxNFe                                                       ³±±
±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ*/
Static Function MarkBrwPC(clArqSQL,clCodFor,clLoja,clNota,clSerie,lPedDoc)
	//Local aCols := aClone(oBrw:aCols)
	//Local aHeader := aClone(oBrw:aHeader)
	Local clQZ4         := 0
	Local olFont        := TFont ():New(,,-11,.T.,.T.,5,.T.,5,.F.,.F.)
	Local alSize    	:= MsAdvSize()
	Local nlTl1     	:= alSize[1]
	Local nlTl2    		:= alSize[2]
	Local nlTl3    		:= alSize[1]+300
	Local nlTl4     	:= alSize[2]+480
	Local clPed         := ""
	Local clItmPC       := ""
	Local alEstru       := {}
	Local llInvert      := .F.
	Local alCampos      := {}
	//Local clTabTmp      := ""
	Local clTMPMark     := ""
	Local clTMPQtd      := 0
	//Local olSayQtd      := NIL
	Local olMsSel01     := NIL
	Local clMarca       := GetMark() // Essa variável não pode ter outro conteudo
	Local nOpca			:= 1
	Local nLinhaSel		:= n
	Local nX			:= 0
	Local lA140IPed		:= ExistBlock("A140IPED")
	Local aCampos		:= {}
	Local nY			:= 0
	Local cCampoUsr		:= ""
	Local nPosCpo		:= 0
	Local lInforma		:= .F.
	Local oTempTable

	Private opDlgMPed   := NIL

	// Foi necessario criar essas variaveis para que fosse possivel usar a funcao padrao do sistema A120Pedido()
	Private INCLUI      := .F.
	Private ALTERA      := .F.
	Private nTipoPed    := 1
	Private cCadastro   := "Pedido de Compra"
	Private l120Auto    := .F.

	If !lPedDoc
		// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
		// |  ESTRUTURA PARA TABELA TEMPORARIA  |
		// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		alEstru := {}
		aadd(alEstru,{"MMARK",     "C",  LEn(clMarca),           0                     })
		aadd(alEstru,{"PED ",      "C",  TamSx3("C7_NUM")[1],    0                     })
		aadd(alEstru,{"ITEM",      "C",  TamSx3("C7_ITEM")[1],   0                     })
		aadd(alEstru,{"DDATA",     "D",  8                   ,   0                     })
		aadd(alEstru,{"QTDDISP" ,  "N",  TamSx3("C7_QUANT")[1],  TamSx3("C7_QUANT")[2] })
		aadd(alEstru,{"PRECO" 	,  "N",  TamSx3("C7_PRECO")[1],  TamSx3("C7_PRECO")[2] })
		aadd(alEstru,{"MMARKOLD",   "C",  LEn(clMarca),           0                     })
		aadd(alEstru,{"CONAPRO",    "C",  TamSx3("C7_CONAPRO")[1],  0                   })
		
		// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
		// |  CAMPOS PARA MSSELECT  |
		// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		alCampos := {}
		aAdd(alCampos,{"MMARK"    , , ""   	       ,""                      	})
		aAdd(alCampos,{"PED"      , , "Pedido"      ,PesqPict("SC7","C7_NUM")  	})
		aAdd(alCampos,{"ITEM"     , , "Item"      ,PesqPict("SC7","C7_ITEM")   })
		aAdd(alCampos,{"DDATA"    , , "Data"      ,                            })
		aAdd(alCampos,{"QTDDISP"  , , "Qtd. Disp."      ,PesqPict("SC7","C7_QUANT")  })
		
		// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
		// |  Ponto de entrada utilizado para adicionar campos na interface de visualização de pedidos  |
		// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		If lA140IPed
			aCampos := ExecBlock("A140IPED",.F.,.F.,{2,alEstru,alCampos})
			If ValType(aCampos[2]) == "A"
				alEstru := aCampos[2][1]
			EndIf
			If ValType(aCampos[3]) == "A"
				alCampos := aCampos[3][1]
			EndIf
		EndIf
		
	Else
		// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
		// |  ESTRUTURA PARA TABELA TEMPORARIA  |
		// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		alEstru := {}
		aadd(alEstru,{"MMARK",     "C",  Len(clMarca),            0                     })
		aadd(alEstru,{"PED ",      "C",  TamSx3("C7_NUM")[1],     0                     })
		aadd(alEstru,{"DDATA",     "D",  8                   ,    0                     })
		aadd(alEstru,{"MMARKOLD",   "C",  LEn(clMarca),           0                     })
		aadd(alEstru,{"CONAPRO",    "C",  TamSx3("C7_CONAPRO")[1],  0                   })
		
		// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
		// |  CAMPOS PARA MSSELECT  |
		// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
		alCampos := {}
		aAdd(alCampos,{"MMARK"    , , ""   	       ,""                      	})
		aAdd(alCampos,{"PED"      , , "Pedido"      ,PesqPict("SC7","C7_NUM")  	})
		aAdd(alCampos,{"DDATA"    , , "Data"      ,                            })
	EndIf

	oTempTable := FWTemporaryTable():New( "TMP" )
	oTemptable:SetFields( aFields )
	oTempTable:Create()
	
	// Cria e seleciona a tabela temporária
	//clTabTmp := CriaTrab(alEstru,.T.)
	//dbUseArea(.T.,,clTabTmp,"TMP",.F.,.F.)
	dbSelectArea("TMP")

	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// |  TRANSFERE OS DADOS PARA A TABELA TEMPORARIA  |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	If !lPedDoc
		dbSelectArea(clArqSql)
		&(clArqSql+"->(dbGoTop())")
		While &(clArqSql+"->(!EOF())")
			clPed 			:= &(clArqSql+"->C7_NUM")
			clItmPC 		:= &(clArqSql+"->C7_ITEM")
			clTMPMark       := ""
			clTMPQtd        := 0
			
			DbSelectArea("TMP")
			If RecLock("TMP",.T.)
				TMP->PED     	:= clPed
				TMP->ITEM    	:= clItmPC
				TMP->DDATA  	:= StoD(&(clArqSql+"->C7_EMISSAO"))
				TMP->QTDDISP 	:= (&(clArqSql+"->C7_QUANT") - (&(clArqSql+"->C7_QTDACLA")+ clQZ4))
				TMP->MMARK   	:= clTMPMark
				TMP->PRECO      := (&(clArqSql+"->C7_PRECO"))
				TMP->CONAPRO    := (&(clArqSql+"->C7_CONAPRO"))
			
				// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				// |  Ponto de entrada utilizado para adicionar campos na interface de visualização de pedidos  |
				// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				If lA140IPed
					If ValType(aCampos[1]) == "A"
						For nY:=1 to Len(aCampos[1])
						cCampoUsr := "CAMPO"+AllTrim(Str(nY))
						nPosCpo := AScan( alEstru, {|x| AllTrim(x[1]) == cCampoUsr } )
							If nPosCpo > 0
								If alEstru[nPosCpo][2]=="D"											// Se campo tipo Data
								TMP->(&(cCampoUsr)) := StoD(&(clArqSql+"->"+aCampos[1][nY]))	// Converte para data
								Else
								TMP->(&(cCampoUsr)) := (&(clArqSql+"->"+aCampos[1][nY]))		// Caso contrário não converte
								EndIf
							Else
							TMP->(&(cCampoUsr)) := (&(clArqSql+"->"+aCampos[1][nY]))
							EndIf
						Next nY
					EndIf
				EndIf
			
				//Marca o registro como já utilizado //oBrw:aCols
				If nLinhaSel>0 .And. !Empty(oBrw:aCols[nLinhaSel,GDFieldPos("DT_PEDIDO",aHeaderSDT)])
					If oBrw:aCols[nLinhaSel,GDFieldPos("DT_PEDIDO",aHeaderSDT)]==clPed .And. oBrw:aCols[nLinhaSel,GDFieldPos("DT_ITEMPC",aHeaderSDT)]==clItmPC
					TMP->MMARK   :=clMarca
					TMP->MMARKOLD:=clMarca
					EndIf
				EndIf
				TMP->(MsUnLock())
			EndIf
		
			DbSelectArea(clArqSql)
			&(clArqSql)->(dbSkip())
		EndDo
	Else
		dbSelectArea(clArqSql)
		&(clArqSql+"->(dbGoTop())")
		While &(clArqSql+"->(!EOF())")
			clPed 			:= &(clArqSql+"->C7_NUM")
			clTMPMark       := ""
		
			DbSelectArea("TMP")
			If RecLock("TMP",.T.)
				TMP->PED     	:= clPed
				TMP->DDATA  	:= StoD(&(clArqSql+"->C7_EMISSAO"))
				TMP->MMARK   	:= clTMPMark
				TMP->CONAPRO    := (&(clArqSql+"->C7_CONAPRO"))
				TMP->(MsUnLock())
				SC7->(dbSetOrder(2))
				For nX := 1 To Len(oBrw:aCols)
					If !Empty(oBrw:aCols[nX,GDFieldPos("DT_PEDIDO",aHeaderSDT)]) .And. oBrw:aCols[nX,GDFieldPos("DT_PEDIDO",aHeaderSDT)]==clPed
					TMP->MMARK   :=clMarca
					TMP->MMARKOLD:=clMarca
					EndIf
				Next nX
			EndIf
		
			DbSelectArea(clArqSql)
			&(clArqSql)->(dbSkip())
		EndDo
	EndIf
	TMP->(dbGoTop())

	DEFINE MSDIALOG opDlgMPed TITLE "Seleção de Pedido de Compra" From nlTl1,nlTl2 to nlTl3,nlTl4 PIXEL

	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// |  CABECALHO DA TELA  |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	@(nlTl1+10),nlTl2+5 to (nlTl1+23),(nlTl2+240) PIXEL OF opDlgMPed
	IF !lPedDoc
		@(nlTl1+14),(nlTl2+010) Say "NF: " + clNota + " - Item: " + AllTrim(oBrw:aCols[nLinhaSel,GDFieldPos("DT_ITEM",aHeaderSDT)]) + " / " + AllTrim(oBrw:aCols[nLinhaSel,GDFieldPos("DT_COD",aHeaderSDT)]) + " - " + Posicione("SB1",1,(_cFilSB1+PadR(oBrw:aCols[nLinhaSel,GDFieldPos("DT_COD",aHeaderSDT)],TamSX3("B1_COD")[1])),"B1_DESC")   Font olFont Pixel Of opDlgMPed
	Else
		@(nlTl1+14),(nlTl2+010) Say "NF: " + clNota + " - Fornecedor: " + clCodFor + "/" + clLoja + " - " + Posicione("SA2",1,xFilial("SA2")+clCodFor+clLoja,"A2_NOME") Font olFont Pixel Of opDlgMPed
	EndIf

	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// |  MARKBROWSE / MSSELECT |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	olMsSel01 :=  MsSelect():New('TMP','MMARK',"",alCampos,@llInvert,@clMarca,{(nlTl1+30),(nlTl2+5),(nlTl3-175),(nlTl4-240)},,opDlgMPed)
	olMsSel01:oBrowse:lColDrag    := .T.
	olMsSel01:bMark := {|| (MarcaReg(clMarca,lPedDoc), olMsSel01:oBrowse:Refresh(), opDlgMPed:Refresh())}

	// ÚÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// |  BOTOES    |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÙ
	obTVisPe := TButton():New(nlTl1+132,nlTl2+6,"Visualisar",opDlgMPed,{|| MsgRun("Pedido"+Space(1)+TMP->PED+" ...","Aguarde", {|| A120Pedido("SC7",PosSC7(TMP->PED),2)})   } ,055,012,,,,.T.)
	DEFINE SBUTTON FROM nlTl1+134,nlTl2+178 TYPE 1 ACTION(eVal( {|| If(At140IVlPd(clCodFor,clLoja,clNota,clSerie,oBrw:aCols[nLinhaSel,GDFieldPos("DT_COD",aHeaderSDT)],lPedDoc),(nOpca:=2, opDlgMPed:End()),)})) ENABLE Of opDlgMPed
	DEFINE SBUTTON FROM nlTl1+134,nlTl2+212 TYPE 2 ACTION opDlgMPed:End() ENABLE Of opDlgMPed

	ACTIVATE DIALOG opDlgMPed CENTERED

	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// | FECHA E DELETA ARQ. TAB. TEMP.     |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	If nOpca == 2
		TMP->(dbGoTop())
		While TMP->(!EOF())
			// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			// | GRAVA O NUMERO DO PEDIDO DE COMPRA NO ACOLS  |
			// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			If !Empty(TMP->MMARK) .And. !Empty(TMP->PED)
				If !lPedDoc//oBrw:aCols
				oBrw:aCols[nLinhaSel,GDFieldPos("DT_PEDIDO",aHeaderSDT)] := TMP->PED
				oBrw:aCols[nLinhaSel,GDFieldPos("DT_ITEMPC",aHeaderSDT)] := TMP->ITEM
				Exit
				Else
				SC7->(dbSetOrder(2))
					For nX := 1 To Len(oBrw:aCols)
						If SC7->(dbSeek(_cFilSC7+oBrw:aCols[nX,GDFieldPos("DT_COD",aHeaderSDT)]+clCodFor+clLoja+TMP->PED))
							If oBrw:aCols[nX,GDFieldPos("DT_QUANT",aHeaderSDT)] <= SC7->C7_QUANT
							oBrw:aCols[nX,GDFieldPos("DT_PEDIDO",aHeaderSDT)] := SC7->C7_NUM
							oBrw:aCols[nX,GDFieldPos("DT_ITEMPC",aHeaderSDT)] := SC7->C7_ITEM
							Else
								If !lInforma
								AVISO("Atenção","Para os itens do pedido com quantidade inferior aos itens correspondentes da nota utilize a opção de vínculo por Item.",{"Voltar"})
								lInforma := .T.
								EndIf
							EndIf
						EndIf
					Next nX
				EndIf
			Else
				If lPedDoc
					If !Empty(TMP->MMARKOLD)
					SC7->(dbSetOrder(2))
						For nX := 1 To Len(oBrw:aCols)
							If SC7->(dbSeek(_cFilSC7+oBrw:aCols[nX,GDFieldPos("DT_COD",aHeaderSDT)]+clCodFor+clLoja+TMP->PED))
							oBrw:aCols[nX,GDFieldPos("DT_PEDIDO",aHeaderSDT)] := ""
							oBrw:aCols[nX,GDFieldPos("DT_ITEMPC",aHeaderSDT)] := ""
							EndIf
						Next nX
					EndIf
				Else
					If !Empty(TMP->MMARKOLD) .And. 	oBrw:aCols[nLinhaSel,GDFieldPos("DT_PEDIDO",aHeaderSDT)] ==  TMP->PED .And. oBrw:aCols[nLinhaSel,GDFieldPos("DT_ITEMPC",aHeaderSDT)] == TMP->ITEM
					oBrw:aCols[nLinhaSel,GDFieldPos("DT_PEDIDO",aHeaderSDT)] := ""
					oBrw:aCols[nLinhaSel,GDFieldPos("DT_ITEMPC",aHeaderSDT)] := ""
					EndIf
				EndIf
			EndIf
			TMP->(DbSkip())
		EndDo
	EndIf

	//---------------------------------
	//Exclui a tabela
	//---------------------------------
	oTempTable:Delete()

	/*
	TMP->(dbCloseArea())
	If File( AllTrim(clTabTmp)+GetDBExtension())
		Ferase(AllTrim(clTabTmp)+GetDBExtension())
	EndIf
	*/
Return Nil


/*ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
±±³Fun‡…o    | MarcaReg	  ³Autor ³ Demetrio Fontes De Los Rios |Data ³ 30/10/09 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
±±³Descri‡ao | Executada quando o registro e marcado                            ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Parametros³ clMarca   = String retornada do GETMark()                        ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Retorno   ³ NIL                                                              ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³ Uso      ³ MarkBrwPC                                                        ³±±
±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ*/
Static Function MarcaReg(clMarca,lPedDoc)
Local nRecno := TMP->(Recno())

// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
// | Verifica se o Pedido está Bloqueado e se o parametro  |
// | MV_RESTNFE permite vinculo com a NFE                  |
// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	If SuperGetMV("MV_RESTNFE")=="S" .And. TMP->CONAPRO=="B"
	RecLock("TMP",.F.)
	TMP->MMARK := ""
	TMP->(MsUnLock())
	Aviso("A140RESTNFE","Pedido está Bloqueado",{"Voltar"})
	Return Nil
	EndIf

// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
// | VERIFICA SE O VALOR E ZERO. SE SIM DESMARCA REGISTRO  |
// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	If !lPedDoc
	TMP->(dbGoTop())
		While TMP->(!EOF())
			If !Empty(TMP->MMARK) .And. nRecno <> TMP->(Recno())
			RecLock("TMP",.F.)
			TMP->MMARK := ""
			TMP->(MsUnLock())
			Exit
			EndIF
		TMP->(DBSKIP())
		EndDo
	EndIf

TMP->(dbGoTo(nRecno))
Return Nil

/*ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
±±³Fun‡…o    |  PosSC7    ³Autor ³ Demetrio Fontes De Los Rios |Data ³ 30/10/09 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
±±³Descri‡ao | Funcao para posicionar a Tabela SC7 no pedido escolhido          ³±±
±±³          | retorna o recno que sera passado como parametro na funcao padrao ³±±
±±³          | do sistema A120Pedido()                                          ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Parametros³ clPed = Numero do pedido de compra                               ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Retorno   ³ nlRet = SC7->(Recno())                                           ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³ Uso      ³ MarkBrwPC	                                                    ³±±
±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ*/
Static Function PosSC7(clPed)
Local nlRet := 0

dbSelectArea("SC7")
dbSetOrder(1)
SC7->(dbGoTop())
	If dbSeek(_cFilSC7+PadR(clPed,TamSx3("C7_NUM")[1]) )
	nlRet := SC7->(Recno())
	EndIf

Return nlRet

/*ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
±±³Fun‡…o    | At140IVlPd ³Autor ³ Rodrigo de Toledo Silva 	   |Data ³ 01/07/11 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
±±³Descri‡ao | Validacao dos campos Qtde e Preco Unit. do pedido de compra com  ³±±
±±³			 | o documento NFe.						                            ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Parametros| clCodFor  = Cod. Fornec./Cli.                                    ³±±
±±³          | clLoja    = Loja                                                 ³±±
±±³          | clNota    = Num. Nota                                            ³±±
±±³          | clSerie   = Serie da Nota                                        ³±±
±±³          | lPedDoc   = Pedido por Documento                                 ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³Retorno   ³ lRetorno                                                         ³±±
±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
±±³ Uso      ³ At140IVlPd                                                       ³±±
±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ*/

Static Function At140IVlPd(clCodFor,clLoja,clNota,clSerie,cCodProd,lPedDoc)

Local aAreaSDT	:= SDT->(GetArea())
Local lRetorno := .T.
Local nRecSDT  := SDT->(Recno())

// Ponto de entrada para validacao do pedido selecionado
	If ExistBlock("COMCOLPC")
	lRetorno := ExecBlock("COMCOLPC",.F.,.F.,{aCols,"TMP"})
	ElseIf !lPedDoc
	// ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
	// | VERIFICA SE A QTDE E VALORES SAO DIVERGENTES DA NOTA  |
	// ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
	SDT->(DbSetOrder(3))
		If !Empty(TMP->MMARK) .And. !Empty(TMP->PED)
			If SDT->(DbSeek(_cFilSDT+clCodFor+clLoja+clNota+clSerie+cCodProd))
				If (SDT->DT_QUANT <> TMP->QTDDISP) .Or. (SDT->DT_VUNIT <> TMP->PRECO)
					If !MsgYesNo("A quantidade e ou preço unitário do pedido selecionado é divergente do item da NFe. Confirma a seleção?","ATENÇÃO!")
					lRetorno := .F.
					EndIf
				EndIf
			EndIf
		EndIF
	EndIf

SDT->(dbGoTo(nRecSDT))
RestArea(aAreaSDT)
Return lRetorno



//Funçoes Auxiliares

/*
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³CSDSFILTROºAutor  ³Ricardo P Sotomayor º Data ³  01/30/12   º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDesc.     ³ Rotina de Filtro e parametros de acesso                    º±±
±±º          ³                                                            º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ AP                                                         º±±
±±ÈÍÍÍÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¼±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
*/

Static Function SDSFILTRO(lTela,lFiltro)

	Local cFilNew := ""
	//Local lAdmin  := FwIsAdmin()
	//Local nLin    := Iif(lAdmin,112,060)
	//Local oCancelar
	//Local oConfirma,oFiltro,oFilAtu,oGroup1
	Local oRadMenu1,oDlgFiltro
	Local nOpc	  := 0
	Local _cCMXML28  := SuperGetMv( "MV_CMXML28" , .F. , "N" ,  )
	Default nTipoFlt:= 1
	Default lFiltro := .F.
	Default lTela   := .t.

	Private cFilAtua := SDS->(DBFILTER())

	DbSelectArea("SDS")
	Set Filter To

	If lTela

		DEFINE MSDIALOG oDlgFiltro TITLE "Filtro" FROM 000, 000  TO 250, 400 COLORS 0, 16777215 PIXEL

		@ 003, 004 GROUP oFiltro TO 109, 194 PROMPT "Opções " OF oDlgFiltro COLOR 0, 16777215 PIXEL

		If SDS->(FieldPos("DS_XMOD")) = 0 .OR. _cCMXML28  == "N"
			@ 010, 011 RADIO oRadMenu1 VAR nTipoFlt ITEMS 	"Apto gerar Pré Nota Fiscal",;
				"Documento com ocorrência",;
				"Emissão Mês Atual",;
				"Emissão Mês Anterior",;
				"Documentos Não Processados",;
				"Contrutor de Filtros",;
				"Paramentros";
				SIZE 179, 094 OF oDlgFiltro COLOR 0, 16777215 PIXEL
		Else
			@ 010, 011 RADIO oRadMenu1 VAR nTipoFlt ITEMS 	"Apto gerar Pré Nota Fiscal",;
				"Documento com ocorrência",;
				"Emissão Mês Atual",;
				"Emissão Mês Anterior",;
				"Documentos Não Processados",;
				"Contrutor de Filtros",;
				"Paramentros",;
				"CT-e",;
				"NF-e";
				SIZE 179, 094 OF oDlgFiltro COLOR 0, 16777215 PIXEL
		EndIf


		DEFINE SBUTTON oSButton1 FROM 112, 140 TYPE 01 OF oDlgFiltro Action(nOpc := 1,oDlgFiltro:End()) ENABLE
		DEFINE SBUTTON oCancelar FROM 112, 167 TYPE 02 OF oDlgFiltro Action(cFilNew := cFilAtua,oDlgFiltro:End()) ENABLE

		ACTIVATE MSDIALOG oDlgFiltro CENTERED

		If nOpc == 1
			COMXMLMARK(cMarca,3,lInverte)

			If nTipoFlt == 7
				Pergunte(cParRot,.T.)
			EndIf

			cFilNew := 'DS_FILIAL =="'+_cFilSDS+'"'

			If !Empty(mv_par02)
				cFilNew += ' .And. DS_DOC  >="'+mv_par01+'".And.DS_DOC   <="'+mv_par02+'"'
			EndIf

			If !Empty(mv_par04)
				cFilNew += ' .And. DS_SERIE  >="'+mv_par03+'".And.DS_SERIE <="'+mv_par04+'"'
			EndIf

			If !Empty(mv_par06)
				cFilNew += ' .And. DS_FORNEC >="'+mv_par05+'".And.DS_FORNEC <="'+mv_par06+'"'
			EndIf

			If nTipoFlt <> 3  .or. nTipoFlt <> 4
				If mv_par07 <= mv_par08
					cFilNew += ' .And. DTOS(DS_EMISSA)>="'+DTOS(mv_par07)+'" .And.DTOS(DS_EMISSA) <="'+DTOS(mv_par08)+'"'
				EndIf
			EndIf

			If nTipoFlt == 1

				cFilNew += ' .And. EMPTY(DS_STATUS) '

			ElseIf nTipoFlt == 2

				cFilNew += ' .And. DS_STATUS=="E" '

			ElseIf nTipoFlt == 3

				cFilNew += ' .And. DTOS(DS_EMISSA)>="'+DTOS(LastDay(dDataBase,1))+'" .And.DTOS(DS_EMISSA) <="'+DTOS(LastDay(dDataBase,0))+'"'

			ElseIf nTipoFlt == 4
				dDataIni := LastDay(dDataBase,1) -1
				dDataIni := LastDay(dDataIni,1)
				dDataFim := LastDay(dDataIni,0)
				cFilNew += ' .And. DTOS(DS_EMISSA)>="'+DTOS(LastDay(dDataIni,1))+'" .And.DTOS(DS_EMISSA) <="'+DTOS(LastDay(dDataFim,0))+'"'
			ElseIf nTipoFlt == 5
				cFilNew += ' .And. DS_STATUS <> "P" '
			ElseIf nTipoFlt == 6
				cFiltro := BuildExpr("SDS")

				If !Empty(cFiltro)
					cFiltro := cFilPrd+".and.("+cFiltro+")"
					If !Empty(cFiltro)
						cFilNew := cFiltro
					EndIf
				Else
					If !Empty(cFilPrd)
						cFilNew := cFilPrd
					EndIf
				EndIf
			ElseIf nTipoFlt == 7
				If mv_par11 == 2
					cFilNew += ' .And. DS_STATUS <> "P" '
				EndIf
			ElseIf nTipoFlt == 8    //Ct-e
				If SDS->(FieldPos("DS_XMOD")) > 0
					cFilNew += ' .And. DS_XMOD" = "2" '
				EndIf
			ElseIf nTipoFlt == 9    //NF-e
				If SDS->(FieldPos("DS_XMOD")) > 0
					cFilNew += ' .And. DS_XMOD" = "1" '
				EndIf
			EndIF
		EndIf
		Set Filter To &cFilNew
		oGet01:oBrowse:REFRESH()
	Else
		If lFiltro
			If SuperGetMv( "MV_CMXML23" , .F. , "" ,  ) == "S"  //GetMv("MV_CMXML23") =="S"
				If !Pergunte(cParRot,.T.)
					Return(.f.)
				EndIf
			Else
				Pergunte(cParRot,.F.)
			EndIf
		Else
			Pergunte(cParRot,.F.)
		EndIf

		cFilPrd := 'DS_FILIAL =="'+_cFilSDS+'"'
		If !Empty(mv_par02)
			cFilPrd += ' .And. DS_DOC >="'+mv_par01+'".And.DS_DOC <="'+mv_par02+'"'
		EndIf
		If !Empty(mv_par04)
			cFilPrd += ' .And. DS_SERIE >="'+mv_par03+'".And.DS_SERIE <="'+mv_par04+'"'
		EndIf
		If !Empty(mv_par06)
			cFilPrd += ' .And. DS_FORNEC >="'+mv_par05+'".And.DS_FORNEC <="'+mv_par06+'"'
		EndIf
		If mv_par07 <= mv_par08
			cFilPrd += ' .And. DTOS(DS_EMISSA) >="'+DTOS(mv_par07)+'" .And.DTOS(DS_EMISSA) <="'+DTOS(mv_par08)+'"'
		EndIf
		If mv_par11 == 2
			cFilPrd += ' .And. DS_STATUS <> "P" '
		EndIf

		DbSelectArea("SDS")
		Set Filter To &cFilPrd
		DbSelectArea("SDS")
		DbGoTop()

		Return(.T.)
	EndIf

	DbSelectArea("SDS")
	DbGoTop()

Return

Static Function SDSLIST()
	Local aCampos := {}
	Local cCpoNot := "DS_XNOME|DS_XFANT|DS_XMOD|DS_XOBSNF|DS_XNAT|DS_TIPO"
	Local aCpoSX3 := {}
	Local _cPar27 := SuperGetMv( "MV_CMXML27" , .F. , "" ,  )
	//Local _cASx3  := GetNextAlias()
	//Local cFilter //:= _cASx3 + "->"+"X3_ARQUIVO"+" == "+"'SE2'"
	Local nX

	//-- Estabelece os campos a serem exibidos na MSSELECT
	//aAdd(aCampos,{'DCF_OK','C','Ok','@'})

	aCpoSX3 := 	FWSX3Util():GetAllFields( "SDS", .F. ) 
	aAdd(aCampos,{"DS_OK"	,"C" ,"" ,"@" })
	//Carrega o vetor com os campos da tabela selecionada
	For nX := 1 To Len(aCpoSX3)
		If X3USADO(aCpoSX3[nX]) .AND. !AllTrim(aCpoSX3[nX]) $ cCpoNot .AND. cNivel>= getSx3Cache(aCpoSX3[nX], "X3_NIVEL") .And. getSx3Cache(aCpoSX3[nX], "X3_BROWSE") <> "N" 
	        aAdd(aCampos,{ 	getSx3Cache(aCpoSX3[nX], "X3_CAMPO"), ' ',  getSx3Cache(aCpoSX3[nX], "X3_TITULO"), getSx3Cache(aCpoSX3[nX], "X3_PICTURE") } )
	    Endif
		If AllTrim(aCpoSX3[nX]) $ cCpoNot
			If SDS->(FieldPos("DS_XNOME")) > 0 .And. SDS->(FieldPos("DS_XFANT")) > 0
				If _cPar27  == "R"
					If AllTrim(aCpoSX3[nX]) == "DS_XNOME"
						aAdd(aCampos,{ 	getSx3Cache(aCpoSX3[nX], "X3_CAMPO"), ' ',  getSx3Cache(aCpoSX3[nX], "X3_TITULO"), getSx3Cache(aCpoSX3[nX], "X3_PICTURE") } )
					EndIf
				ElseIf _cPar27  == "F"
					If AllTrim(aCpoSX3[nX]) == "DS_XFANT"
						aAdd(aCampos,{ 	getSx3Cache(aCpoSX3[nX], "X3_CAMPO"), ' ',  getSx3Cache(aCpoSX3[nX], "X3_TITULO"), getSx3Cache(aCpoSX3[nX], "X3_PICTURE") } )
					EndIf
				ElseIf _cPar27  == "T"
					If AllTrim(aCpoSX3[nX]) == "DS_XNOME"
						aAdd(aCampos,{ 	getSx3Cache(aCpoSX3[nX], "X3_CAMPO"), ' ',  getSx3Cache(aCpoSX3[nX], "X3_TITULO"), getSx3Cache(aCpoSX3[nX], "X3_PICTURE") } )
					EndIf
					If AllTrim(aCpoSX3[nX]) == "DS_XFANT"
						aAdd(aCampos,{ 	getSx3Cache(aCpoSX3[nX], "X3_CAMPO"), ' ',  getSx3Cache(aCpoSX3[nX], "X3_TITULO"), getSx3Cache(aCpoSX3[nX], "X3_PICTURE") } )
					EndIf
				EndIf
			ENDIF
		EndIf
	Next nX
	/*
	cFilter := _cASx3 + "->"+"X3_ARQUIVO"+" == "+"'SDS'"
	OpenSXs(NIL, NIL, NIL, NIL, cEmpAnt, _cASx3, "SX3", NIL, .F.)
	lOpen := Select(_cASx3) > 0

	If (lOpen)
		DbSelectArea(_cASx3)
		(_cASx3)->( DbSetOrder(2) )
		DbSetFilter({|| &(cFilter)}, cFilter)
		DbGoTop()
		While (_cASx3)->(!Eof()) .And.((_cASx3)->X3_ARQUIVO=="SDS")
			If X3USO((_cASx3)->X3_USADO).And.cNivel>=(_cASx3)->X3_NIVEL.And.(_cASx3)->X3_BROWSE <> "N" .And.(_cASx3)->X3_CONTEXT <> "V"  .AND. !Alltrim(SX3->X3_CAMPO) $ cCpoNot
				aAdd(aCampos,{Alltrim((_cASx3)->X3_CAMPO)	,"" ,(_cASx3)->X3_TITULO ,(_cASx3)->X3_PICTURE })
			Endif
			If Alltrim((_cASx3)->X3_CAMPO) $ cCpoNot
				If SDS->(FieldPos("DS_XNOME")) > 0 .And. SDS->(FieldPos("DS_XFANT")) > 0
					If ExisteSX6("MV_CMXML27") //CriarSX6("MV_CMXML27","C","Monstra na listagem inicial, Razão Social(R), Nome Fantasia(F) ou Ambos(T) ","T")
						_cPar27 := SuperGetMv( "MV_CMXML27" , .F. , "" ,  )  //GetMv("MV_CMXML27")
						If _cPar27  == "R"
							If  Alltrim((_cASx3)->X3_CAMPO) == "DS_XNOME"
								aAdd(aCampos,{Alltrim((_cASx3)->X3_CAMPO)	,"" ,(_cASx3)->X3_TITULO ,(_cASx3)->X3_PICTURE })
							EndIf
						ElseIf _cPar27  == "F"
							If  Alltrim((_cASx3)->X3_CAMPO) == "DS_XFANT"
								aAdd(aCampos,{Alltrim((_cASx3)->X3_CAMPO)	,"" ,(_cASx3)->X3_TITULO ,(_cASx3)->X3_PICTURE })
							EndIf
						ElseIf _cPar27  == "T"
							If  Alltrim((_cASx3)->X3_CAMPO) == "DS_XNOME"
								aAdd(aCampos,{Alltrim((_cASx3)->X3_CAMPO)	,"" ,(_cASx3)->X3_TITULO ,(_cASx3)->X3_PICTURE })
							EndIf
							If  Alltrim((_cASx3)->X3_CAMPO) == "DS_XFANT"
								aAdd(aCampos,{Alltrim((_cASx3)->X3_CAMPO)	,"" ,(_cASx3)->X3_TITULO ,(_cASx3)->X3_PICTURE })
							EndIf
						EndIf
					EndIf
				EndIf
			EndIf
			(_cASx3)->(DbSkip())
		End
		(_cASx3)->(dbCloseArea())
	EndIf
	*/
Return aCampos
