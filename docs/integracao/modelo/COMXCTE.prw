#INCLUDE "PROTHEUS.CH"
#INCLUDE "XMLXFUN.CH"
#Include "TbiConn.ch"

#DEFINE ENTER Chr(13)+Chr(10)

/*
ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
±±ÉÍÍÍÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍËÍÍÍÍÍÍÑÍÍÍÍÍÍÍÍÍÍÍÍÍ»±±
±±ºPrograma  ³ COMXCTE  ºAutor  ³Ricardo P Sotomayor º Data ³  01/27/15   º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÊÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±³Descri‡ao ³ Esse arquivo contém funçoes responsáveis pelo 			  º±±
±±³          ³ funcionamento da opção de importação de XML de Nota Fiscal º±±
±±³          ³ Eletronica. Baseado no Fonte do Sr Paulo Bindo de 30/01/12 º±±
±±º          ³                                                            º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºDesc.     ³ Funçoes importaçao de XML Nota Fiscal SEFAZ                º±±
±±º          ³ Modelo 55                                        		  º±±
±±º          ³ LayOut 2.00 - OK                                 		  º±±
±±º          ³ LayOut 3.10 - OK                           			      º±±
±±º          ³ Modelo 57                                        		  º±±
±±º          ³ Modelo CT-e - Ref e Compras de serviços de Frete(Despesa)  º±±
±±º          ³ Testes		                                       		  º±±
±±º          ³ Modelo CT-e - Ref a C.de Estoque(Custo)(Não implementado)  º±±
±±ÌÍÍÍÍÍÍÍÍÍÍØÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¹±±
±±ºUso       ³ BJ - Software                                              º±±
±±ÈÍÍÍÍÍÍÍÍÍÍÏÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍÍ¼±±
±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
*/
User Function COMXCTE(cFile,lJob,lWeb,lLote,cPathR,lPerg)
Local lRet    		:= .T.                                  
Local lProces 		:= .T.
//Local cXMLOrig  	:= ""
Local cError    	:= ""
Local cWarning      := ""
Local _CST			:= 0
Local _VBC			:= 0
Local _VICMS		:= 0
Local _PICMS		:= 0
Local _cTes			:= ""
Local _pRedBC		:= 0
Local _vBCSTRet		:= 0
Local _vICMSSTRet	:= 0
Local _pICMSSTRet 	:= 0
Local _vCred	 	:= 0
Local _indSN	 	:= 0
Local _pRedBCOutraUF:= 0
Local _vBCOutraUF	:= 0
Local _pICMSOutraUF	:= 0
Local _vICMSOutraUF	:= 0

Local lImp 		:= .T.
Local cCodigo 	:= ""
Local cLoja 	:= ""
Local _aArSF1 	:= SF1->(GetArea())
Local cCFOPNF   := ""
Local _cMensag  := ""
Local _x,nX,nY
//Static lConvAsc	:= FindFunction("ConvAsc")

Private lMSErroAuto := .F.
Private cPerFret:= "COMXCTE"
Private aCabs  := {}
Private aItens := {}
Private cChaveFat:=""

Private cEmailAdm 	:= GETMV("MV_CMXML01")
Private cEmailErro  := GETMV("MV_CMXML02")
Private _cConta     := ""
Private _cSenha		:= ""
Private cTextoErro  := ""
Private cAssunto 	:= ""
Private cCorpo		:= ""

//U_PutSx1(cPerFret,"01","Tipo de CTE"	 		,"","","MV_CH1","N",1						,0,0,"C",""											,""		,"","","MV_PAR01","Compras","","","","Vendas "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"02","Vencimento"		 	,"","","MV_CH2","D",008						,0,0,"G","NaoVazio().and.MV_PAR02 >= dDatabase"		,""		,"","","MV_PAR02","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"03","Natureza"		 		,"","","MV_CH3","C",TamSx3('E2_NATUREZ')[1]	,0,0,"G","NaoVazio()"								,"SED"	,"","","MV_PAR03","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"04","Produto Frete"	 	,"","","MV_CH4","C",TamSx3('D1_COD')[1]		,0,0,"G","NaoVazio()"								,"SB1"	,"","","MV_PAR04","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"05","Condição de Pgto"		,"","","MV_CH5","C",TamSx3('F1_COND')[1]	,0,0,"G","NaoVazio()"								,"SE4"	,"","","MV_PAR05","","","",""," "," "," "," "," "," "," "," ","","","","")

//U_PutSx1(cPerFret,"06","TES CST ICMS 00"		,"","","MV_CH6","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR06","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"07","TES CST ICMS 20"		,"","","MV_CH7","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR07","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"08","TES CST ICMS 45"		,"","","MV_CH8","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR08","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"09","TES CST ICMS 60"		,"","","MV_CH9","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR09","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"10","TES CST ICMS 90"		,"","","MV_CHA","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR10","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"11","TES CST ICMS SN"		,"","","MV_CHB","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR11","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerFret,"12","TES CST ICMS OUTRA UF","","","MV_CHC","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR12","","","",""," "," "," "," "," "," "," "," ","","","","")

//U_PutSx1(cPerFret,"13","Classifica CTE?"	 	,"","","MV_CHD","N",1						,0,0,"C",""											,""		,"","","MV_PAR13","Sim","","","","Não"," "," "," "," "," "," "," ","","","","")

Pergunte(cPerFret,.f.)
If lPerg
	If !Pergunte(cPerFret)
		Aviso(cTitulo,"Processo cancelado pelo usuario",{"OK"},2,"Cancelado pelo usuario.")
		Return
	EndIf
EndIf
	
If MV_PAR01 == 1
	Aviso("Atenção","Rotina de Importação de XML de CTE(Compras) em desenvolvimento.",{"Voltar"})
	Return
EndIf
	
If !File(cStrtPthcte +cFile)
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
	cXML 	:= MemoRead(cStrtPthcte +cFile)
	cXMLOri := cXML
	cXML 	:= U_COMXRSC(cXML)	//remove caracteres especiais não aceitos pelo encode
	
	If Empty(cXML)
		cXML := cXMLOri
	EndIf
	
	//-- Nao processa conhecimentos de transporte
	If !"</CTE>" $ Upper(cXML)
		FErase(cStrtPthcte+cFile)
		lProces := .F.
	EndIf
	oXml	:= XmlParserFile(cStrtPthcte + cFile,"_",@cError,@cWarning)//XmlParserFile("\XMLTemp\" + aFiles[nX][1], "_", @cError, @cWarning )
	
	If Empty(oXml) .Or. !Empty(cError)
		If lJob
			ConOut(Replicate("=",80))
			ConOut("COMXCTE Error:")
			ConOut("Arquivo: " +cFile)
			ConOut("Ocorrencia: " +cError)
			ConOut(Replicate("=",80))
		Else
			Aviso("Erro",cError,{"OK"},2,"COMXCTE")
		EndIf
		
		//-- Move arquivo para pasta dos erros
		cArqTXT := cStrtPthcte+cFile
		//copia o arquivo antes da transacao
		cNomNovArq  := cStrErrocte+cFile
		If MsErase(cNomNovArq)
			__CopyFile(cArqTXT,cNomNovArq)
			cAssunto := 'Importacao XML CTE entrada com Erros'
			cCorpo   := cError //"Nota Emitida para o CPF/CNPJ:"+cCNPJInf
			//ENVIA E-MAIL
			U_XmlMail(cAssunto,cCorpo,cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote)
			FErase(cStrtPthcte+cFile)
		EndIf
		lProces := .F.
	EndIf
	
	oCT         := oXml:_CTEPROC:_CTE

	If XmlChildEx(oCT:_INFCTE, "_INFCTENORM")!= NIL
		If XmlChildEx(oCT:_INFCTE:_INFCTENORM, "_INFDOC")!= NIL
			If XmlChildEx(oCT:_INFCTE:_INFCTENORM:_INFDOC, "_INFNFE")!= NIL
				If ValType(oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE) == "A"
					_cMensag := "Documentos Originarios: "
					For _x := 1 to Len(oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE) 
						_cMensag += oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE[_x]:_CHAVE:TEXT+Iif( _x < Len(oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE), " , ","")
					Next
					cChaveFat:= ""
                ElseIf ValType(oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE) == "O"
					If XmlChildEx(oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE, "_CHAVE")!= NIL
						_cMensag := "Documentos Originarios: "+oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE:_CHAVE:TEXT
						cChaveFat:= oCT:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE:_CHAVE:TEXT
					EndIf
				EndIF		
			EndIf	
		ElseIf XmlChildEx(oCT:_INFCTE, "_REM")!= NIL   //oCT:_INFCTE:_REM:_INFNFE
		   If  XmlChildEx(oCT:_INFCTE:_REM, "_INFNFE")!= NIL
				If ValType(oCT:_INFCTE:_REM:_INFNFE) == "A"
					//If XmlChildEx(oCT:_INFCTE:_REM:_INFNFE, "_CHAVE")
					_cMensag := "Documentos Originarios: "
					For _x := 1 to Len(oCT:_INFCTE:_REM:_INFNFE) 
						_cMensag += oCT:_INFCTE:_REM:_INFNFE[_x]:_CHAVE:TEXT+Iif( _x < Len(oCT:_INFCTE:_REM:_INFNFE), " , ","")
					Next
					cChaveFat:= ""
					//EndIf
				Endif		
		   EndIf 
		EndIf		
	EndIf

	oEmitente   := oCT:_INFCTE:_EMIT
	oIdent      := oCT:_INFCTE:_IDE
	oDestino    := oCT:_INFCTE:_Dest
	oTotal      := oCT:_INFCTE:_VPrest
	oAutoriz    := oXml:_CTEPROC:_PROTCTE
	cxNome      := oEmitente:_XNOME:TEXT
	cxFant      := ""//oEmitente:_XFANT:TEXT
	If XmlChildEx(oEmitente, "_XFANT")!= NIL
		cxFant  := oEmitente:_XFANT:TEXT
	Else
		cxFant  := cxNome
	EndIf
	
	_cnatOp		:= oIdent:_NATOP:TEXT
	oImp 		:= XmlChildEx(oCT:_INFCTE:_IMP, "_ICMS")
	nBaseICM	:= 0
	nCredIcm	:= 0
	nPICM		:= 0
	cCSTICM		:= ""
	_nVlUnit	:= Val(oTotal:_VTPREST:TEXT)
	_cMensag    := ""
	//oXml:_CTEPROC:_CTE:_INFCTE:_INFCTENORM:_INFDOC:_INFNFE:_CHAVE:TEXT
	
	If oImp != NIL
		lImp := .T.
		oICMS00		:= XmlChildEx(oImp, "_ICMS00")
		oICMS20		:= XmlChildEx(oImp, "_ICMS20")
		oICMS45		:= XmlChildEx(oImp, "_ICMS45")
		oICMS60		:= XmlChildEx(oImp, "_ICMS60")
		oICMS90		:= XmlChildEx(oImp, "_ICMS90")
		oICMSOU		:= XmlChildEx(oImp, "_ICMSOUTRAUF")
		oICMSSN		:= XmlChildEx(oImp, "_ICMSSN")
		
		If oICMS00 != NIL
			//PutSx1(cPerFret,"06","TES CST ICMS 00"		,"","","MV_CH6","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR06","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMS00 CST Obrig.
			//ICMS00 vBC Obrig.
			//ICMS00 pICMS Obrig.
			//ICMS00 vICMS Obrig.
			_CST	:= Val(oICMS00:_CST:TEXT)
			_VBC	:= Val(oICMS00:_VBC:TEXT)
			_VICMS	:= Val(oICMS00:_VICMS:TEXT)
			_PICMS	:= Val(oICMS00:_PICMS:TEXT)
			_cTes	:= MV_PAR06
		EndIf
		
		If oICMS20 != NIL
			//PutSx1(cPerFret,"07","TES CST ICMS 20"		,"","","MV_CH7","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR07","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMS20 CST Obrig.
			//ICMS20 pRedBC Obrig.
			//ICMS20 vBC Obrig.
			//ICMS20 pICMS Obrig.
			//ICMS20 vICMS Obrig.
			_CST	:= Val(oICMS20:_CST:TEXT)
			_pRedBC	:= Val(oICMS20:_pRedBC:TEXT)
			_VBC	:= Val(oICMS20:_VBC:TEXT)
			_VICMS	:= Val(oICMS20:_VICMS:TEXT)
			_PICMS	:= Val(oICMS20:_PICMS:TEXT)
			_cTes	:= MV_PAR07
		EndIf
		
		If oICMS45 != NIL
			//PutSx1(cPerFret,"08","TES CST ICMS 45"		,"","","MV_CH8","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR08","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMS45 CST Obrig.
			_CST	:= Val(oICMS45:_CST:TEXT)
			_cTes	:= MV_PAR08
		EndIf
		
		If oICMS60 != NIL
			//PutSx1(cPerFret,"09","TES CST ICMS 60"		,"","","MV_CH9","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR09","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMS60 CST Obrig.
			//ICMS60 vBCSTRet Obrig.
			//ICMS60 vICMSSTRet Obrig.
			//ICMS60 pICMSSTRet Obrig.
			//ICMS60 vCred Obrig.
			_CST	 	:= Val(oICMS60:_CST:TEXT)
			_vBCSTRet	:= Val(oICMS60:_vBCSTRet:TEXT)
			_vICMSSTRet := Val(oICMS60:_vICMSSTRet:TEXT)
			_pICMSSTRet := Val(oICMS60:_pICMSSTRet:TEXT)
			_vCred	 	:= Val(oICMS60:_vCred:TEXT)
			_cTes 	 	:= MV_PAR09
		EndIf
		
		
		If oICMS90 != NIL
			//PutSx1(cPerFret,"10","TES CST ICMS 90"		,"","","MV_CHA","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR10","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMS90 CST Obrig.
			//ICMS90 pRedBC Obrig
			//ICMS90 vBC Obrig.
			//ICMS90 pICMS Obrig.
			//ICMS90 vICMS Obrig.
			//ICMS90 vCred Obrig.
			_CST	 	:= Val(oICMS90:_CST:TEXT)
			_pRedBC	 	:= Val(oICMS90:_pRedBC:TEXT)
			_vBC	 	:= Val(oICMS90:_vBC:TEXT)
			_pICMS	 	:= Val(oICMS90:_pICMS:TEXT)
			_vICMS	 	:= Val(oICMS90:_vICMS:TEXT)
			_vCred	 	:= Val(oICMS90:_vCred:TEXT)
			_cTes 	 	:= MV_PAR10
		EndIf
		
		If oICMSSN != NIL
			//PutSx1(cPerFret,"11","TES CST ICMS SN"		,"","","MV_CHB","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR11","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMSSN indSN Obrig.
			_indSN	 	:= Val(oICMSSN:_indSN:TEXT)
			_cTes 	 	:= MV_PAR11
		EndIf
		
		If oICMSOU != NIL
			//PutSx1(cPerFret,"12","TES CST ICMS OUTRA UF","","","MV_CHC","C",003						,0,0,"G",""											,"SF4"	,"","","MV_PAR12","","","",""," "," "," "," "," "," "," "," ","","","","")
			//ICMSOutraUF CST Obrig.
			//ICMSOutraUF pRedBCOutraUF Obrig.
			//ICMSOutraUF vBCOutraUF Obrig.
			//ICMSOutraUF pICMSOutraUF Obrig.
			//ICMSOutraUF vICMSOutraUF Obrig.
			_CST	 		:= Val(oICMSOU:_CST:TEXT)
			_pRedBCOutraUF	:= Val(oICMSOU:_pRedBCOutraUF:TEXT)
			_vBCOutraUF	 	:= Val(oICMSOU:_vBCOutraUF:TEXT)
			_pICMSOutraUF 	:= Val(oICMSOU:_pICMSOutraUF:TEXT)
			_vICMSOutraUF 	:= Val(oICMSOU:_vICMSOutraUF:TEXT)
			_cTes			:= MV_PAR12
		EndIf
		
		_CnpjEmit  := oEmitente:_CNPJ:Text
		cTabEmit := "SA2
		cCampoCGC:= "A2_CGC"
		cCampoBLQ:= "A2_MSBLQL"
		
		_aFornec := {}
		DbSelectArea(cTabEmit)
		(cTabEmit)->(dbSetOrder(3))
		If (cTabEmit)->(dbSeek(xFilial(cTabEmit)+_CnpjEmit))
			While (cTabEmit)->(!Eof()) .and.  _CnpjEmit == (cTabEmit)->&(cCampoCGC)
				If (cTabEmit)->&(cCampoBLQ) <> "1"  //.And. Empty(cCodigo)
					cCodigo := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_COD")
					cLoja   := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_LOJA")
					cNome   := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_NOME")
					cRazao  := (cTabEmit)->&(Substr(cTabEmit,2,2)+"_NREDUZ")
					
					AaDd(_aFornec,{cCodigo,cLoja,cNome,cRazao,_CnpjEmit})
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
				/*
				//Aviso("Erro",If(cTipoNF == "N","Fornecedor","Cliente") +" de CNJP/CPF numero " +cCGC +" inexistente na base.",{"OK"},2,"ReadXML")
				If Aviso("Atenção",If(cTipoNF == "N","Fornecedor","Cliente")+" de CNJP/CPF " +_CnpjEmit +" - "+cxNome+" não encontrado . Deseja Incluir? ",{"Sim","Não"})==1
					U_SDSINCSA2(oEmitente,"SA2","CTE")
					DbSelectArea("SA2")
					("SA2")->(dbSetOrder(3))
					If (cTabEmit)->(dbSeek(xFilial(cTabEmit)+_CnpjEmit))
						While (cTabEmit)->(!Eof()) .and.  _CnpjEmit == (cTabEmit)->&(cCampoCGC)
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
				cArqTXT := cStrtPthcte+cFile
				//copia o arquivo antes da transacao
				cNomNovArq  := cStrErrocte+cFile
				If MsErase(cNomNovArq)
					frename(cNomNovArq,cStrtPthcte+_cChave+'.xml' )
					cNomNovArq  := cStrtPthcte+_cChave+'.xml'
					//ENVIA E-MAIL
					U_XmlMail('Importacao XML NFe entrada com Erros',cTextoErro,cEmailErro,cEmailAdm,cNomNovArq,_cConta,_cSenha ,lJob,lWeb,lLote)
					__CopyFile(cArqTXT,cNomNovArq)
					FErase(cStrtPthcte+cFile)
				EndIf
				
				lProces := .F.
			EndIF
		EndIf
		
		If lProces
			_cNumCTe:= StrZero(Val(oIdent:_NCT:Text),9)
			_cEmissa:= SubStr(oIdent:_DHEMI:TEXT,9,2) + "/" + SubStr(oIdent:_DHEMI:TEXT,6,2) + "/" + SubStr(oIdent:_DHEMI:TEXT,1,4)
			//    _cChavNFE:= SubStr(oCT:_INFCTE:_ID:Text,4,40)
			_cChave := oAutoriz:_INFPROT:_chCTe:TEXT
			// Procura a série e acrescenta espaços necessários, pois no XML não conta os espaços
			// e a série precisa ter 3 caracteres para busca no SF1
			_cSerCTe:= oIdent:_SERIE:Text + Space(3 - Len(oIdent:_SERIE:Text))
			// Se encontrar o CTE já incluído, passa para o próximo xml
			cVerLay := Alltrim(oCT:_INFCTE:_VERSAO:TEXT)
			DbSelectArea("SDS")
			cFilAtua := SDS->(DBFILTER())
			Set Filter To
			DbSetOrder(2)
			DbGoTop()
			
			lFound := SDS->(DbSeek(xFilial("SDS")+_cChave))//Filial + Chave de acesso
			
			DbSelectArea("SDS")
			Dbgotop()
			If !Empty(cFilAtua)
				Set Filter To &cFilAtua
			EndIf
			If lJob
				cIdEnt := U_COMXGETID()
			EndIf
			
			If !lFound
				//VERIFICA O STATUS NA RECEITA FEDERAL E EM CASO DE REJEICAO NAO IMPORTA
				If _lUsaTSS
					If lLote
						aStatus := U_COMXCHV(_cChave,lLote,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXML:_InfNfe:_Id:Text),44),cIdEnt,lJob)
						lStatus := aStatus[1]
					Else
						lStatus := U_COMXCHV(_cChave,lLote,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXML:_InfNfe:_Id:Text),44),cIdEnt,lJob)
					EndIf
				Else
					lStatus := .F.
				EndIf
				If lStatus
					If GetMv("MV_CMXML24") == "N"
						If !lJob
							MsgStop("CTE com problemas, rotina Cancelada!","COMMI010")
							Return
						Else
							ConOut(Replicate("=",80))
							ConOut("COMXCTE Error:")
							ConOut("Arquivo: " +cFile)
							ConOut("CTE com problemas, rotina Cancelada!" +SDS->(DS_DOC+"/"+DS_SERIE);
							+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +".")
							ConOut(Replicate("=",80))
						EndIf
						U_XmlMail("cte com problemas, rotina Cancelada!","CTE com problemas, rotina Cancelada!",cEmailAdm,cEmailErro,cNomNovArq, _cConta, _cSenha ,lJob,lWeb,lLote) //para que seja enviado um arquivo em anexo o arquivo deve estar dentro da pasta protheus_data
						Return
					EndIf
				EndIf
			Else //lFound
				cTextoErro :="COMXCTE Error:"+ENTER
				cTextoErro +="Arquivo: " +cFile+ENTER
				cTextoErro +="Ocorrencia: ID de CTE ja registrado na NF " +SDS->(DS_DOC+"/"+DS_SERIE)+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +"."+ENTER
				
				//-- Move arquivo para pasta dos erros
				cArqTXT := cStrtPthcte+cFile
				//copia o arquivo antes da transacao
				cNomNovArq  := cStrErrocte+cFile
				If MsErase(cNomNovArq)
					frename(cNomNovArq,cStrtPthcte+_cChave+'.xml' )
					cNomNovArq  := cStrtPthcte+_cChave+'.xml'
					__CopyFile(cArqTXT,cNomNovArq)
					//ENVIA E-MAIL
					U_XmlMail("COMXCTE Error:",cTextoErro,cEmailAdm,cEmailErro,cNomNovArq,_cConta,_cSenha ,lJob,lWeb,lLote)
					FErase(cStrtPthcte+cFile)
					If MsErase(cPathR)
						//__CopyFile(cArqTXT,cNomNovArq)
						FErase(cPathR)
					EndIf
				EndIf
				
				If lJob
					ConOut(Replicate("=",80))
					ConOut("COMXCTE Error:")
					ConOut("Arquivo: " +cFile)
					ConOut("Ocorrencia: ID de CTE ja registrado no CTE " +SDS->(DS_DOC+"/"+DS_SERIE);
					+" do fornecedor " +SDS->(DS_FORNEC+"/"+DS_LOJA) +".")
					ConOut(Replicate("=",80))
				Else
					If !lLote
						Aviso("Atenção",cTextoErro,{"OK"},2,"COMXCTE")
					EndIf
					//para que seja enviado um arquivo em anexo o arquivo deve estar dentro da pasta protheus_data
				EndIf
				lProces := .F.
			EndIf
		EndIf
		
		If lProces
			//cte
			//Private cStrtPthcte	:= ""
			//Private cStrtLdocte	:= ""
			//Private c2StrPthcte	:= ""
			//Private c3StrPthcte	:= ""
			//Private cStrErrocte	:= ""
			
			_cArquivo:= Iif(!Empty(_cChave),_cChave+".xml",AllTrim(cFile))
			
			c2StrPthcte	:= Trim(cStrtLdocte)+AllTrim(Str(Year(Ctod(_cEmissa))))+"\"
			c3StrPthcte	:= Trim(c2StrPthcte)+AllTrim(Str(Month(Ctod(_cEmissa))))+"\"	//MES
			MakeDir(c2StrPthcte) //CRIA DIRETOTIO ANO
			MakeDir(c3StrPthcte) //CRIA DIRETOTIO MES
			//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
			//³ Grava os Dados do Cabecalho - SDS  ³
			//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
			
			DbSelectArea("SDS")
			aHeadSDS := {}
			AADD(aHeadSDS,{{"DS_FILIAL"	,xFilial("SDS")													     	},; //Filial
			{"DS_CNPJ"		,_CnpjEmit																			},; //CGC
			{"DS_DOC"		,_cNumCTe 																			},; //Numero do Documento
			{"DS_SERIE"		,_cSerCTe 																			},; //Serie
			{"DS_FORNEC"	,cCodigo																			},; //Fornecedor
			{"DS_LOJA"		,cLoja 																				},; //Loja do Fornecedor
			{"DS_EMISSA"	,Ctod(_cEmissa)															   			},; //Data de Emissão
			{"DS_EST"		,Posicione("SA2",1,xFilial("SA2")+cCodigo+cLoja,"A2_EST")							},; //Estado de emissao da NF
			{"DS_TIPO"		,"N" 										    							 		},; //Tipo da Nota
			{"DS_FORMUL"	,"N" 																		 		},; //Formulario proprio
			{"DS_DTDIGI"	,dDataBase 																	 		},; //Dtda de digitaçao
			{"DS_ESPECI"	,"CTE"																		  		},; //Especie
			{"DS_ARQUIVO"	,AllTrim(_cArquivo)															   		},; //Arquivo importado
			{"DS_STATUS"	,"3"																		   		},; //Status
			{"DS_CHAVENF"	,AllTrim(_cChave)																	},; //Chave de Acesso da NF
			{"DS_VERSAO"	,cVerLay															   				},; //Versão
			{"DS_USERIMP"	,Iif(!Empty(cUserName),cUserName,"JOB" ) 											},; //Usuario na importacao
			{"DS_DATAIMP"	,dDataBase																			},; //Data importacao do XML
			{"DS_HORAIMP"	,SubStr(Time(),1,5)																	}}) //Hora importacao XML
			/*
			{"DS_SEGURO"	,Val(oXML:_INFNFE:_TOTAL:_ICMSTOT:_vSeg:TEXT)										},; //Valor Seguro
			{"DS_DESPESA"	,Val(oXML:_INFNFE:_TOTAL:_ICMSTOT:_vOutro:TEXT)										},; //Valor Desconto
			{"DS_DESCONTO"	,Val(oXML:_INFNFE:_TOTAL:_ICMSTOT:_vDesc:TEXT)										},; //Valor Desconto
			*/
			If SDS->(FieldPos("DS_XNAT")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XNAT",_cnatOp})
			EndIf
			
			If SDS->(FieldPos("DS_XNOME")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XNOME",cxNome})
			EndIf
			If SDS->(FieldPos("DS_XFANT")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XFANT",cxFant})
			EndIf
			If SDS->(FieldPos("DS_XOBSNF")) > 0 .And. !Empty(_cMensag) //oCT:_INFCTE:_COMPL:_XOBS:TEXT
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XOBSNF",_cMensag})
			EndIf
			If SDS->(FieldPos("DS_XMOD")) > 0
				AADD(aHeadSDS[Len(aHeadSDS)],{"DS_XMOD","2"})
			EndIf
			
			aItemSDT := {}
			If MV_PAR01 == 2
				If XmlChildEx(oIdent, "_CFOP")!= NIL  //oIdent:_CFOP:TEXT
					cCFOPNF	 := AllTrim(oIdent:_CFOP:TEXT)
				EndIf
				cProduto := MV_PAR04
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³ Verifica se existe a Tag para os valores de frete/seguro/despesa³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				nFretItem  	:= 0
				nDespItem  	:= 0
				nSegItem   	:= 0
				nDescItem  	:= 0
				cCfop 	 	:= 'N'
				cPedido 	:= Space(TamSx3("DT_PEDIDO")[1])
				cItemPed	:= Space(TamSx3("DT_ITEMPC")[1])
				nQuant   	:= 1
				nPrecUni 	:= _nVlUnit
				nVTotal     := nPrecUni*nPrecUni
				
				If SDS->(FieldPos("DS_VALMERC")) > 0
					AADD(aHeadSDS[Len(aHeadSDS)],{"DS_VALMERC",nVTotal})
				EndIf
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³ Dados dos Itens - SDT	   ³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				DbSelectArea("SDT")
				//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
				//³  DADOS DO PRODUTO      ³
				//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
				AADD(aItemSDT,{{"DT_FILIAL" ,xFilial("SDT")			},; //Filial
				{"DT_CNPJ"		,_CnpjEmit							},; //CGC
				{"DT_COD"		,cProduto							},; //Codigo do produto
				{"DT_PRODFOR"	,cProduto							},; //Cdgo do pduto do Fornecedor
				{"DT_DESCFOR"	,"Frete"							},; //Dcao do pduto do Fornecedor
				{"DT_ITEM"   	,Strzero(1,TamSX3("D1_ITEM")[1])	},; //Item
				{"DT_QUANT"  	,nQuant								},; //Qtde
				{"DT_VUNIT"		,nPrecUni							},; //Vlor Unitário
				{"DT_FORNEC"	,cCodigo							},; //Forncedor
				{"DT_LOJA"   	,cLoja								},; //Lja
				{"DT_DOC"    	,_cNumCTe							},; //DocmTo
				{"DT_SERIE"		,_cSerCTe						   	},; //Serie
				{"DT_DESPESA"	,nDespItem							},; //Valor Despesa
				{"DT_SEGURO"	,nSegItem							},; //Valor Seguro
				{"DT_VALDESC"	,nDescItem							},; //Valor Desconto
				{"DT_PEDIDO"	,cPedido							},; //Pedido
				{"DT_ITEMPC"	,cItemPed							},; //Item do pedido
				{"DT_TOTAL"		,nVTotal							}}) //Vlor Total
				//{"DT_VALFRE"	,nFretItem							},; //Valor Frete
				
				If SDT->(FieldPos("DT_XCFOP")) > 0
					aAdd(aItemSDT[1],{"DT_XCFOP" ,cCFOPNF})
				EndIf
				
				If SDT->(FieldPos("DT_XTES")) > 0
					aAdd(aItemSDT[1],{"DT_XTES" ,_cTes})
				EndIf
				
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
		
					lErroSDS := .F.
					End Transaction
					DbSelectArea("SF1")
					dbSetOrder(1)  //F1_FILIAL+F1_DOC+F1_SERIE+F1_FORNECE+F1_LOJA+F1_TIPO
					DbGoTop()
					If DbSeek(xFilial("SF1")+SDS->(DS_DOC+DS_SERIE+SDS->DS_FORNEC+DS_LOJA))
						RecLock("SDS",.F.)
						If lStatus
							If _lUsaTSS
								aStatus := U_COMXCHV(_cChave,.t.,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXML:_InfNfe:_Id:Text),44),cIdEnt,lJob)
								SDS->DS_STATUS := "4"
								SDS->DS_DOCLOG := aStatus[2]
								SDS->DS_OK	   := ""
								If !lLote
									Aviso("Atenção","A CT-e: "+SDS->(DS_DOC+" Serie:"+DS_SERIE)+" consta na base da SEFAZ com a seguinte situação: "+aStatus[2],{"Voltar"})
								EndIf
							EndIf
						Else
							SDS->DS_STATUS := "1"
							SDS->DS_OK     := ""
						EndIf
						MsUnlock("SDS")
					Else
						If lStatus
							If _lUsaTSS
								aStatus := U_COMXCHV(_cChave,.t.,lJob,lWeb)///ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)/ConsNFeChave(Right(AllTrim(oXML:_InfNfe:_Id:Text),44),cIdEnt,lJob)
								RecLock("SDS",.F.)
								SDS->DS_STATUS := "4"
								SDS->DS_DOCLOG := aStatus[2]
								SDS->DS_OK	   := ""
								MsUnlock("SDS")
							Else
								aStatus := {.f.,"TSS não Configurado. Sem consulta de Chave de NF-e junto a SEFAZ"}
							EndIf
						Else
							If SDS->DS_STATUS == "3"
								If GetMV("MV_CMXML13") == "S"
									aRet := U_COMXCHV(SDS->DS_CHAVENF,.T.,.T.,.T.)//(cChaveNFe,lLote,lJob,lWeb)
								Else
									aRet:={.F.,"TSS não Configurado. Sem consulta de Chave junto a SEFAZ"}
								EndIf
								
								aCabs  := {}
								aItens := {}
								
								aadd(aCabs,{"F1_TIPO"	,"N" })
								aadd(aCabs,{"F1_FORMUL"	,"N" })
								aadd(aCabs,{"F1_DOC"	,SDS->DS_DOC })
								aadd(aCabs,{"F1_SERIE"	,SDS->DS_SERIE })
								aadd(aCabs,{"F1_EMISSAO",SDS->DS_EMISSA })
								aadd(aCabs,{"F1_FORNECE",SDS->DS_FORNEC })
								aadd(aCabs,{"F1_LOJA"	,SDS->DS_LOJA })
								aadd(aCabs,{"F1_ESPECIE","CTE" })
								aadd(aCabs,{"F1_COND"	,MV_PAR05 })
								aadd(aCabs,{"F1_CHVNFE"	,SDS->DS_CHAVENF })
								aadd(aCabs,{"E2_VENCTO"	,MV_PAR02 })
								aadd(aCabs,{"E2_NATUREZ",MV_PAR03 })
								
								aAdd(aItens, {})
								aAdd(aItens[Len(aItens)], { "D1_FILIAL"	,xFilial('SD1')                     , Nil})
								aAdd(aItens[Len(aItens)], { "D1_ITEM"  	,SDT->DT_ITEM 			   			, Nil})
								aAdd(aItens[Len(aItens)], { "D1_COD"   	,SDT->DT_COD						, Nil})
								aAdd(aItens[Len(aItens)], { "D1_QUANT" 	,SDT->DT_QUANT						, Nil})
								aAdd(aItens[Len(aItens)], { "D1_VUNIT"  ,SDT->DT_VUNIT						, Nil})
								aAdd(aItens[Len(aItens)], { "D1_TOTAL"  ,SDT->DT_TOTAL						, Nil})
								If !Empty(_cTes)
									aAdd(aItens[Len(aItens)], { "D1_TES"  ,_cTes							, Nil})
									aAdd(aItens[Len(aItens)], { "D1_PICM" ,_PICMS							, Nil})
								EndIf
								
								lMSErroAuto := .F.
								lAutoErrNoFile:= .T.
								Begin Transaction
								
								If Empty(_cTes)
									MSExecAuto({|x,y,z| MATA140(x,y,z)}, aCabs, aItens, 3)
								Else
									MSExecAuto({|x,y,z| MATA103(x,y,z)}, aCabs, aItens, 3)
								EndIf
								
								If !lMsErroAuto
									//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
									//³ APOS EXECUTADA A ROTINA AUTOMATICA                 ³
									//³ ATUALIZA REGISTRO ( STATUS, DATA IMPORTACAO ...)   ³
									//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
									dbSelectArea("SDS")
									RecLock("SDS",.F.)
									SDS->DS_STATUS  :="1"
									SDS->DS_USERPRE := cUserName
									SDS->DS_DATAPRE := dDataBase
									SDS->DS_HORAPRE := Time()
									SDS->DS_OK	    := " "
									SDS->DS_DOCLOG  := aRet[2]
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
									DisarmTransaction()
									
									RecLock("SDS",.F.)
									SDS->DS_DOCLOG := cErroExAut //
									SDS->DS_STATUS := "2"
									SDS->DS_OK	   := ""
									MsUnlock()
									If !lLote
										If GETMV("MV_CMXML21") == "S"
											MostraErro()
										EndIf
									EndIf
								EndIf
								End Transaction
							EndIf
						EndIf
					EndIf
					
					cArqTXT := cStrtPthcte+cFile
					//copia o arquivo antes da transacao
					cNomNovArq  := c3StrPthcte+cFile
					If MsErase(cNomNovArq) //frename(cArqTXT , cStrtPthcte+_cChave+".xml" )
						frename(cArqTXT , cStrtPthcte+_cChave+".xml" )//frename(cNomNovArq , c3StartPath+_cChave+".xml" )
						cNomNovArq  := c3StrPthcte+_cChave+".xml"
						__CopyFile(cStrtPthcte+_cChave+".xml",cNomNovArq) //__CopyFile(cArqTXT,cNomNovArq)
						FErase(cStrtPthcte+_cChave+".xml")//FErase(cStrtPthcte+cFile)
					EndIf
				Else
					//-- Move arquivo para pasta dos erros
					cArqTXT := cStrtPthcte+cFile
					//copia o arquivo antes da transacao
					cNomNovArq  := cStrErrocte+cFile
					If MsErase(cNomNovArq)
						frename(cArqTXT , cStrtPthcte+_cChave+".xml" )//frename(cNomNovArq,cStrtPthcte+_cChave+'.xml' )
						cNomNovArq  := cStrtPthcte+_cChave+'.xml'
						__CopyFile(cStrtPthcte+_cChave+".xml",cNomNovArq) //__CopyFile(cArqTXT,cNomNovArq)
						FErase(cStrtPthcte+_cChave+".xml")//FErase(cStrtPthcte+cFile)
					EndIf
				EndIf
			Else
				Aviso("Atenção","Rotina de Importação de XML de CTE(Compras) em desenvolvimento.",{"Voltar"})
			EndIf
		EndIf
	EndIf
EndIf
Pergunte(cParRot,.f.)
RestArea(_aArSF1)
Return(lRet)

User Function COMXSF2(cChave,cTipo)
Local aRet := {.F.,"","","","",""} // Existe NF,Filial,Doc,Serie,Cliente,Loja
Local aArea:= GetArea()
Local aAreaSF2:=SF2->(GetArea())
Local _cQuery := ""
Default cTipo := "C"
Default cChave:= ""

If !Empty(cChave)
	_cQuery := " SELECT F2_FILIAL,F2_DOC,F2_SERIE,F2_CLIENTE,F2_LOJA, R_E_C_N_O_ AS D2_RECNO FROM " +RetSqlName("SD2")
	_cQuery += " WHERE D_E_L_E_T_ <> '*' "
	_cQuery += " AND F2_CHVNFE = '"+cChave+"' "
	If Select("TRBSF2") > 0
		TRBSF2->(dbCloseArea())
	EndIf
	
	//TcQuery _cQuery new Alias "TRBSF2"
	dbUseArea(.T.,"TOPCONN",TCGENQRY(,,_cQuery),"TRBSF2",.F.,.T.)

	DbSelectArea("TRBSF2")
	If TRBSF2->(EOF()) .AND. TRBSF2->(BOF()) 
		TRBSF2->(dbCloseArea())
		Return(aRet)
    EndIf
	
	If cTipo == "C" //Consulta   
		aRet := {.T.,TRBSF2->F2_FILIAL,;
				TRBSF2->F2_DOC,;
				TRBSF2->F2_SERIE,;
				TRBSF2->F2_CLIENTE,;
				TRBSF2->F2_LOJA} // Existe NF,Filial,Doc,Serie,Cliente,Loja	
	ElseIf cTipo == "V" //Visualisar
		DbSelectArea("SF2")
		DbGoto(TRBSF2->D2_RECNO)
		Mc090Visual("SF2",TRBSF2->D2_RECNO,2)	
	EndIf                      
	TRBSF2->(dbCloseArea())
EndIf	
RestArea(aArea)
RestArea(aAreaSF2)
Return(aRet)
