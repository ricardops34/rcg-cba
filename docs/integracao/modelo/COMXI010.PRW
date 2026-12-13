#INCLUDE "Totvs.ch"
#INCLUDE "TOPConn.ch"
#include "TbiConn.ch"
#include "TbiCode.ch"
#Include "Xmlxfun.ch"
#include 'hbutton.ch'
#Include "Colors.ch"

#DEFINE ENTER Chr(13)+Chr(10)

/*
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
%/////////////////////////////////////////////////////////////////////////////////%
%/+===========+==============+===============================+==================+/%
%/| Programa  | COMXI010     | Autor: Ricardo P Sotomayor    | Data: 03/03/2015 |/%
%/+===========+==============+===============================+==================+/%
%/| Descricao | Funçoes Auxiliares importaçao de XML Nota Fiscal SEFAZ          |/%
%/|           | Modelo 55 LayOut 2.0 - OK                                       |/%
%/+===========+=================================================================+/%
%/| Uso       | Compras                                                         |/%
%/+===========+==============+===============================+==================+/%
%/| Revisão   | 12/01/2018   | Por: Marcelo                  | GLPI:            |/%
%/+===========+==============+===============================+==================+/%
%/////////////////////////////////////////////////////////////////////////////////%
%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%
*/

User Function SDTSA5(cForn,cLoja,cProdFor,cProdSis,ltela,cDescXml,cNcmXml,cTipoNF,cUnidXml)

    Local aArea := GetArea()
    Local oGroup1,oGroup2,oDlgSA5

//Local cDescSIS := Iif(Empty(cProdSis),CriaVar("B1_DESC"),Posicione("SB1",1,xFilial("SB1")+cProdSis,"B1_DESC"))
//Local cNCMSis  := Iif(Empty(cProdSis),CriaVar("B1_POSIPI"),Posicione("SB1",1,xFilial("SB1")+cProdSis,"B1_POSIPI")) //CriaVar("B1_POSIPI")
    Local nOpc	   := 0

    Local cTabela := If(cTipoNF # "N","SA7","SA5")
    Local cCampo1 := If(cTipoNF # "N","A7_PRODUTO","A5_PRODUTO")
    Local cCampo2 := If(cTipoNF # "N","A7_FILIAL","A5_FILIAL")
    Local cCampo3 := If(cTipoNF # "N","A7_CLIENTE","A5_FORNECE")
    Local cCampo4 := If(cTipoNF # "N","A7_LOJA","A5_LOJA")
    Local cCampo5 := If(cTipoNF # "N","A7_CODCLI","A5_CODPRF")
    Local cCampo6 := If(cTipoNF # "N","A7_MSBLQL","A5_MSBLQL")
    Local cQuery  := ""
    Local cB1COD  := CriaVar("A5_PRODUTO")
    Local cCodXml := cProdFor
    //Local aSB5	  := {}
    Local cUnid1  := "" //Posicione("SB1",1,xFilial("SB1")+cProduto,"B1_UM")
    Local cUnid2  := "" //Posicione("SB1",1,xFilial("SB1")+cProduto,"B1_SEGUM")
    Local _cDscPrd	:= ""
    //Local nY

    Private oCODSis,oNCMSis,oDescSIS
//,oGroup1,oGroup2,oDlgSA5
    Private	cNCMSis  := CriaVar("B1_POSIPI")
    Private	cDescSIS := CriaVar("B1_DESC")
    Private	cUnidSIS := CriaVar("B1_UM")
    Private lMsErroAuto := .F.

    Default ltela 	:= .f.
    Default cDescXml:= ""
    Default cNcmXml := ""
    Default cUnidXml:= ""

    _cFilSA1	:= xFilial("SA1")
    _cFilSA2	:= xFilial("SA2")
    _cFilSB1	:= xFilial("SB1")

    cProdFor := NoAcento(Alltrim(cProdFor))
    cProdFor := Iif(Len(cProdFor)==TamSX3(cCampo5)[1],cProdFor,cProdFor+Space(TamSX3(cCampo5)[1]-Len(cProdFor)))

    If ltela
        cProdSis := cCodXml
        DbSelectArea("SB1")
        DbSetOrder(1)
        If DbSeek(_cFilSB1+cProdSis)
            cDescSIS := SB1->B1_DESC// Iif(Empty(cProdSis),CriaVar("B1_DESC"),Posicione("SB1",1,xFilial("SB1")+cProdSis,"B1_DESC"))
            cNCMSis  := SB1->B1_POSIPI //Iif(Empty(cProdSis),CriaVar("B1_POSIPI"),Posicione("SB1",1,xFilial("SB1")+cProdSis,"B1_POSIPI")) //CriaVar("B1_POSIPI")
            cUnidSIS := SB1->B1_UM
            cUni2SIS := SB1->B1_SEGUM
        Else
            cProdSis := CriaVar("A5_PRODUTO")
            cDescSIS := CriaVar("B1_DESC")
            cNCMSis  := CriaVar("B1_POSIPI")
            cUnidSIS := CriaVar("B1_UM")
            cUni2SIS := CriaVar("B1_SEGUM")
        EndIf

        DEFINE MSDIALOG oDlgSA5 TITLE "Amarração Produto X Fornecedor" FROM 000, 000  TO 220, 500 COLORS 0, 16777215 PIXEL

        @ 002, 004 GROUP oGroup1 TO 097, 120 PROMPT "Produto XML: " OF oDlgSA5 COLOR 0, 16777215 PIXEL //080,120
        @ 011, 008 SAY oSay1 PROMPT "Cod:" SIZE 015, 007 OF oGroup1 COLORS 0, 16777215 PIXEL
        @ 024, 008 SAY oSay2 PROMPT "NCM:" SIZE 025, 007 OF oGroup1 COLORS 0, 16777215 PIXEL
        @ 036, 008 SAY oSay3 PROMPT "Descrição:" SIZE 025, 007 OF oGroup1 COLORS 0, 16777215 PIXEL
        @ 078, 008 SAY oSay7 PROMPT "Unidade:" SIZE 025, 007 OF oGroup2 COLORS 0, 16777215 PIXEL
        @ 010, 034 MSGET oCodXml VAR cCodXml SIZE 081, 010 OF oGroup1 COLORS 0, 16777215 READONLY PIXEL
        @ 023, 034 MSGET oNCMXML VAR cNCMXML SIZE 081, 010 OF oGroup1 COLORS 0, 16777215 READONLY PIXEL
        @ 044, 008 GET oDescXML VAR cDescXML OF oGroup1 MULTILINE SIZE 108, 031 COLORS 0, 16777215 READONLY HSCROLL PIXEL
        @ 077, 034 MSGET oUnXml VAR cUnidXml SIZE 081, 010 OF oGroup2 COLORS 0, 16777215 READONLY PIXEL

        @ 002, 125 GROUP oGroup2 TO 095, 244 PROMPT "Produto Sistema: " OF oDlgSA5 COLOR 0, 16777215 PIXEL //079, 244
        @ 011, 133 SAY oSay4 PROMPT "Cod:" SIZE 015, 007 OF oGroup2 COLORS 0, 16777215 PIXEL
        @ 024, 133 SAY oSay5 PROMPT "NCM:" SIZE 025, 007 OF oGroup2 COLORS 0, 16777215 PIXEL
        @ 036, 133 SAY oSay6 PROMPT "Descrição:" SIZE 025, 007 OF oGroup2 COLORS 0, 16777215 PIXEL
        @ 078, 133 SAY oSay8 PROMPT "U.M.:" SIZE 025, 007 OF oGroup2 COLORS 0, 16777215 PIXEL
        @ 010, 162 MSGET oCODSis VAR cProdSis SIZE 081, 010 VALID U_SA5B1VL(cProdSis) OF oGroup2 COLORS 0, 16777215 F3 "SB1" PIXEL
        @ 023, 162 MSGET oNCMSis VAR cNCMSis  SIZE 081, 010 OF oGroup2 COLORS 0, 16777215 READONLY PIXEL
        @ 044, 133 GET oDescSIS VAR cDescSIS  OF oGroup2 MULTILINE SIZE 108, 031 COLORS 0, 16777215 READONLY HSCROLL PIXEL
        @ 077, 162 MSGET oUnSIS VAR cUnidSIS  SIZE 030, 010 OF oGroup2 COLORS 0, 16777215 READONLY PIXEL
        @ 077, 192 MSGET oUn2SI VAR cUni2SIS  SIZE 030, 010 OF oGroup2 COLORS 0, 16777215 READONLY PIXEL

        @ 096, 164 BUTTON oButton1 PROMPT "Confirmar" SIZE 037, 012 Action (oDlgSA5:End(),nOpc := 1) OF oDlgSA5 PIXEL
        @ 096, 207 BUTTON oButton2 PROMPT "Cancelar"  SIZE 037, 012 Action (oDlgSA5:End(),nOpc := 0) OF oDlgSA5 PIXEL

        ACTIVATE MSDIALOG oDlgSA5 CENTERED

        If nOpc == 0 .or. Empty(cProdSis)
            RestArea(aArea)
            Return
        EndIf

    EndIf

    cQuery := "SELECT " + cCampo1 + " ," + cTabela + ".R_E_C_N_O_ AS " + cTabela + "_RECNO FROM " + RetSqlName(cTabela) + " " + cTabela
    cQuery += " WHERE " + cTabela + ".D_E_L_E_T_ = '' AND "
    cQuery += cCampo2 + " = '" + xFilial(cTabela) +"' AND "
    cQuery += cCampo3 + " = '" + cForn +"' AND "
    cQuery += cCampo4 + " = '" + cLoja +"' AND "
    cQuery += cCampo5 + " = '" + cProdFor +"' AND "
    cQuery += cCampo1 + " = '" + cProdSis +"'"

    If cTipoNF # "N"
        If SA7->(FieldPos(cCampo6)) > 0
            cQuery += "AND "+ cCampo6 +" <> '1'"
        EndIf
    Else
        If SA5->(FieldPos(cCampo6)) > 0
            cQuery += "AND "+ cCampo6 +" <> '1'"
        EndIf
    EndIf

    If Select("TRB") > 0
        TRB->(dbCloseArea())
    EndIf

    TcQuery cQuery new Alias "TRB"

    If !TRB->(EOF())
        cB1COD := TRB->(&cCampo1)
        DbSelectArea("SB1")
        DbSetOrder(1)
        If !DbSeek(_cFilSB1+cB1COD)
            cB1COD := CriaVar("DT_COD")
        EndIf
    Else
        cB1COD := CriaVar("DT_COD")//cProduto2	:= cProduto+Space(15-Len(cProduto))
    EndIf

    TRB->(dbCloseArea())

    If Empty(cB1COD)

        _cDscPrd	:= Iif(Empty(cDescXML),GetAdvFVal("SB1","B1_DESC",_cFilSB1 + Alltrim(cProdSis),1),cDescXML)
        cUnid1		:= GetAdvFVal("SB1","B1_UM",_cFilSB1 + Alltrim(cProdSis),1)	//Posicione("SB1",1,_cFilSB1 + Alltrim(cProdSis),"B1_UM")
        cUnid2		:= GetAdvFVal("SB1","B1_SEGUM",_cFilSB1 + Alltrim(cProdSis),1)	//Posicione("SB1",1,_cFilSB1 + Alltrim(cProdSis),"B1_SEGUM")

        DbSelectArea("SA5")
        DbSetOrder(1)//A5_FILIAL+A5_FORNECE+A5_LOJA+A5_PRODUTO
        //DbGoTop()
        If DbSeek(xFilial("SA5") + cForn + cLoja + Alltrim(cProdSis))

		/*
		AaDd(aSB5,{"A5_CODPRF"	,cProdFor		,nil})
		//AaDd(aSB5,{"A5_NOMPROD" ,Iif(Empty(cDescXML),Posicione("SB1",1,_cFilSB1+cProdSis,"B1_DESC"),cDescXML),nil})
		AaDd(aSB5,{"A5_NOMPROD", _cDscPrd,nil})
		
		MSExecAuto({|x,y| mata060(x,y)},aSB5,4)
		
            If lMsErroAuto
			//MostraErro()
            EndIf
		*/
		/*Totvs 12.1.25*/
            nOpc := 4
            oModel := FWLoadModel('MATA061')

            oModel:SetOperation(nOpc)
            oModel:Activate()

            //Cabeçalho
            //oModel:SetValue('MdFieldSA5','A5_CODPRF',cProdFor)
            oModel:SetValue('MdFieldSA5','A5_PRODUTO',Alltrim(cProdSis))
            oModel:SetValue('MdFieldSA5','A5_NOMPROD',_cDscPrd)

            //Grid
            oModel:SetValue('MdGridSA5','A5_FORNECE',cForn)
            oModel:SetValue('MdGridSA5','A5_LOJA' ,cLoja)
            oModel:SetValue('MdGridSA5','A5_CODPRF' ,cProdFor)
            //oModel:SetValue('MdGridSA5','A5_NOMEFOR', 'FOR. P/ ROTINA MATA061 - CT001')

            //Nova linha na Grid
            //oModel:GetModel("MdGridSA5"):AddLine()
            //oModel:SetValue('MdGridSA5','A5_FORNECE',cForn2)
            //oModel:SetValue('MdGridSA5','A5_LOJA' ,cLoja2)
            //oModel:SetValue('MdGridSA5','A5_NOMEFOR', 'FOR. P/ ROTINA MATA061 - CT001')

            If oModel:VldData()
                oModel:CommitData()
            Endif

            oModel:DeActivate()

            oModel:Destroy()
		/*Totvs 12.1.25*/

        Else
            //cUnidXml := ""
            //cUnid1 := Posicione("SB1",1,_cFilSB1+cProdSis,"B1_UM")
            //cUnid2 := Posicione("SB1",1,_cFilSB1+cProdSis,"B1_SEGUM")
            cUMNFE := "1"
            If Alltrim(cUnidXml) == cUnid1
                cUMNFE := "1"
            ElseIf Alltrim(cUnidXml) == cUnid2
                cUMNFE := "2"
            EndIf

            //If SDT->(FieldPos("DT_XUM")) > 0
            //	cUnidXml := SDT->DT_XUM
            //EndIf
            //GetAdvFVal("SB1","B1_UM",_cFilSB1 + Alltrim(cProdSis),1)
            //Posicione("SA2",1,xFilial("SA2")+cForn+cLoja,"A2_NOME")
			/*
			AaDd(aSB5,{"A5_FILIAL"	,xFilial("SA5")	,nil})
			AaDd(aSB5,{"A5_FORNECE"	,cForn			,nil})
			AaDd(aSB5,{"A5_LOJA"	,cLoja			,nil})
			//AaDd(aSB5,{"A5_NOMEFOR" ,GetAdvFVal("SA2","A2_NOME",_cFilSA2 + cForn + cLoja,1),nil})
			AaDd(aSB5,{"A5_NOMEFOR" ,Posicione("SA2",1,_cFilSA2+cForn+cLoja,"A2_NOME"),nil})
			AaDd(aSB5,{"A5_CODPRF"	,cProdFor		,nil})
			AaDd(aSB5,{"A5_UMNFE"	,cUMNFE,nil})
			AaDd(aSB5,{"A5_PRODUTO"	,Alltrim(cProdSis),nil})
			AaDd(aSB5,{"A5_NOMPROD" ,_cDscPrd,nil})
			
			MSExecAuto({|x,y| mata060(x,y)},aSB5,3)
			
				If lMsErroAuto
				//MostraErro()
						cErroExAut := ""
						aErro := GetAutoGRLog()
					For nY := 1 To Len(aErro)
							cErroExAut += aErro[nY] +ENTER
					Next nY
						DisarmTransaction()
						
						RecLock("SDS",.F.)
						SDS->DS_DOCLOG := cErroExAut //
						SDS->DS_STATUS := 'E'
						SDS->DS_OK	   := ""
						MsUnlock()

				EndIf
			*/
			/*Totvs 12.1.25*/
            nOpc := 3
            oModel := FWLoadModel('MATA061')

            oModel:SetOperation(nOpc)
            oModel:Activate()

            //Cabeçalho
            oModel:SetValue('MdFieldSA5','A5_PRODUTO',Alltrim(cProdSis))
            oModel:SetValue('MdFieldSA5','A5_NOMPROD',_cDscPrd)

            //Grid
            oModel:SetValue('MdGridSA5','A5_FORNECE',cForn)
            oModel:SetValue('MdGridSA5','A5_LOJA'   ,cLoja)
            oModel:SetValue('MdGridSA5','A5_CODPRF' ,cProdFor)
            //oModel:SetValue('MdGridSA5','A5_NOMEFOR', 'FOR. P/ ROTINA MATA061 - CT001')

            //Nova linha na Grid
            //oModel:GetModel("MdGridSA5"):AddLine()
            //oModel:SetValue('MdGridSA5','A5_FORNECE',cForn2)
            //oModel:SetValue('MdGridSA5','A5_LOJA' ,cLoja2)
            //oModel:SetValue('MdGridSA5','A5_NOMEFOR', 'FOR. P/ ROTINA MATA061 - CT001')

            If oModel:VldData()
                oModel:CommitData()
            Endif

            oModel:DeActivate()

            oModel:Destroy()
			/*Totvs 12.1.25*/

        EndIf

    EndIf

    RestArea(aArea)

Return

User Function SA5B1VL(cProdSis)

    Local lRet := Existcpo("SB1",cProdSis)
    Local aAreaSb1 := SB1->(GetArea())

    If lRet
        DbSelectArea("SB1")
        If SB1->(FieldPos("B1_MSBLQL")) > 0
            DbSetOrder(1)
            If DbSeek(_cFilSB1+cProdSis)
                If SB1->B1_MSBLQL == "1"
                    lRet := .F.
                EndIf
            Else
                lRet := .F.
            EndIf
        EndIf
    EndIf

    If lRet
        cNCMSis  := Iif(Empty(cProdSis),CriaVar("B1_POSIPI"),SB1->B1_POSIPI) //CriaVar("B1_POSIPI")
        cDescSIS := Iif(Empty(cProdSis),CriaVar("B1_DESC"),SB1->B1_DESC)
    Else
        cNCMSis  := CriaVar("B1_POSIPI")
        cDescSIS := CriaVar("B1_DESC")
    EndIf
    If Empty(cProdSis)
        lRet:= .t.
    EndIf
    oNCMSis:Refresh()
    oDescSIS:Refresh()
    RestArea(aAreaSb1)

Return lRet
/*
User Function SDSINCSA2(oFornece,cTabEmi,cTipo)

    Local cCadastro := ""
    Local aPos		:={}
    Local aArea		:= GetArea()
    //Local aUf		:= {}
    Local nOpca 	:= 0
    Local cCnpj 	:= ""
    //Local bCampo   	:= {|nCPO| Field(nCPO) }
    Local lLojaFil 	:= Upper(Alltrim(SuperGetMv( "MV_CMXML29" , .F. , "" ,  ))) == "S"  //Upper(Alltrim(GetMv("MV_CMXML29")))=="S"
    Local aAreaSA2 	:= SA2->(GetArea())
    Local aAreaSA1 	:= SA1->(GetArea())
    Local nX,nY

    //Private aRotina := { { " "," ",0,1 } ,{ " "," ",0,2 },{ " "," ",0,3 } }
    Private cTudoOk := ".T."
    Private bOk     := &("{|| "+cTudoOk+"}")
    Private nOpc 	:= 3
    Private aRotina := { { " "," ",0,1 } ,{ " "," ",0,2 },{ " "," ",0,3 } }
    Private nRegSA1 := SA1->(RecNo())
    Private nRegSA2 := SA2->(RecNo())
    Private nReg 	:= Iif(cTabEmi == "SA2",nRegSA2,nRegSA1)

    Default cTipo 	:= "NFE"

    _cFilSAX	:= xFilial(cTabEmi)

    If cTabEmi == "SA2"
        If ValType(oFornece)  == "O"
            DbSelectArea("SA2")
            RegToMemory("SA2", .T., .F. )

            If lLojaFil
                If cTipo == "NFE"
                    cCnpj := oFornece:_CNPJ:TEXT+Space(Len(M->A2_CGC)-Len(oFornece:_CNPJ:TEXT))
                ElseIf cTipo == "CTE"
                    cCnpj := oFornece:_CNPJ:TEXT+Space(Len(M->A2_CGC)-Len(oFornece:_CNPJ:TEXT))
                EndIf
                DbSelectArea("SA2")
                DbSetOrder(3)
                If dbSeek(_cFilSAX+Substr(cCnpj,1,8))
                    M->A2_COD := SA2->A2_COD
                    M->A2_LOJA:= SA2->A2_LOJA
                    While !eof() .And. Substr(cCnpj,1,8) == Substr(SA2->A2_CGC,1,8)// .And. M->A2_COD == SA2->A2_COD
                        M->A2_LOJA:= SOMA1(SA2->A2_LOJA)
                        DbSkip()
                    End
                    RestArea(aAreaSA2)
                ELSE
                    M->A2_COD 	:= IiF(Empty(M->A2_COD),GetSx8Num("SA2","A2_COD"),M->A2_COD)
                    M->A2_LOJA	:= IiF(Empty(M->A2_LOJA),"01",M->A2_LOJA)
                EndIf
                DbSelectArea("SA2")
                dbSetOrder(1)
                //DbGotop()
                If ("SA2")->(dbSeek(_cFilSAX+M->A2_COD))
                    While !eof() .And. M->A2_COD == SA2->A2_COD
                        If 	M->A2_LOJA == SA2->A2_LOJA
                            M->A2_LOJA:= SOMA1(SA2->A2_LOJA)
                        EndIf
                        DbSkip()
                    End
                EndIf
                RestArea(aAreaSA2)

            Else
                M->A2_COD 	:= IiF(Empty(M->A2_COD),GetSx8Num("SA2","A2_COD"),M->A2_COD)
                M->A2_LOJA	:= IiF(Empty(M->A2_LOJA),"01",M->A2_LOJA)
            EndIf
            If cTipo == "NFE"

                M->A2_NOME  := Substr(FwNoAccent(UPPER(oFornece:_XNOME:TEXT+Space(Len(M->A2_NOME)-Len(oFornece:_XNOME:TEXT)))),1,TamSx3('A2_NOME')[1])
                If XmlChildEx(oFornece,"_XFANT") <> NIL
                    //M->A2_NREDUZ := oFornece:_XFANT:TEXT+Space(Len(M->A2_NREDUZ)-Len(oFornece:_XFANT:TEXT))
                    M->A2_NREDUZ := Substr(FwNoAccent(UPPER(oFornece:_XFANT:TEXT+Space(Len(M->A2_NREDUZ)-Len(oFornece:_XFANT:TEXT)))),1,TamSx3('A2_NREDUZ')[1])
                Else
                    M->A2_NREDUZ := Substr(FwNoAccent(UPPER(M->A2_NOME)),1,TamSx3('A2_NREDUZ')[1])
                EndIf
                M->A2_CGC	 := oFornece:_CNPJ:TEXT+Space(Len(M->A2_CGC)-Len(oFornece:_CNPJ:TEXT))
                //M->A2_END	 := oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT
                M->A2_END	 := Substr(FwNoAccent(UPPER(oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT)),1,TamSx3('A2_END')[1])
                //M->A2_BAIRRO := oFornece:_ENDEREMIT:_XBAIRRO:TEXT
                M->A2_BAIRRO := Substr(FwNoAccent(UPPER(oFornece:_ENDEREMIT:_XBAIRRO:TEXT)),1,TamSx3('A2_BAIRRO')[1])
                M->A2_COD_MUN:= Substring(oFornece:_ENDEREMIT:_CMUN:TEXT,3,Len(oFornece:_ENDEREMIT:_CMUN:TEXT))
                If XmlChildEx(oFornece:_ENDEREMIT, "_FONE") <> NIL
                    M->A2_TEL 	 := oFornece:_ENDEREMIT:_FONE:TEXT
                EndIf
                M->A2_EST 	 := oFornece:_ENDEREMIT:_UF:TEXT
                M->A2_CEP	 := oFornece:_ENDEREMIT:_CEP:TEXT
                M->A2_INSCR  := oFornece:_IE:TEXT
                M->A2_TIPO   := Iif(Len(M->A2_CGC) == 11,'F','J' )
            ElseIf cTipo == "CTE"
                M->A2_NOME  := Substr(FwNoAccent(UPPER(oFornece:_XNOME:TEXT+Space(Len(M->A2_NOME)-Len(oFornece:_XNOME:TEXT)))),1,TamSx3('A2_NOME')[1])
                //M->A2_NOME  := oFornece:_XNOME:TEXT+Space(Len(M->A2_NOME)-Len(oFornece:_XNOME:TEXT))
                If XmlChildEx(oFornece,"_XFANT") <> NIL
                    M->A2_NREDUZ := Substr(FwNoAccent(UPPER(oFornece:_XFANT:TEXT+Space(Len(M->A2_NREDUZ)-Len(oFornece:_XFANT:TEXT)))),1,TamSx3('A2_NREDUZ')[1])
                    //M->A2_NREDUZ := oFornece:_XFANT:TEXT+Space(Len(M->A2_NREDUZ)-Len(oFornece:_XFANT:TEXT))
                Else
                    //M->A2_NREDUZ := M->A2_NOME
                    M->A2_NREDUZ := Substr(FwNoAccent(UPPER(M->A2_NOME)),1,TamSx3('A2_NREDUZ')[1])
                EndIf
                M->A2_CGC	 := oFornece:_CNPJ:TEXT+Space(Len(M->A2_CGC)-Len(oFornece:_CNPJ:TEXT))
                //M->A2_END	 := oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT
                M->A2_END	 := Substr(FwNoAccent(UPPER(oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT)),1,TamSx3('A2_END')[1])
                //M->A2_BAIRRO := oFornece:_ENDEREMIT:_XBAIRRO:TEXT
                M->A2_BAIRRO := Substr(FwNoAccent(UPPER(oFornece:_ENDEREMIT:_XBAIRRO:TEXT)),1,TamSx3('A2_BAIRRO')[1])
                M->A2_COD_MUN:= Substring(oFornece:_ENDEREMIT:_CMUN:TEXT,3,Len(oFornece:_ENDEREMIT:_CMUN:TEXT))
                If XmlChildEx(oFornece:_ENDEREMIT, "_FONE") <> NIL
                    M->A2_TEL 	 := oFornece:_ENDEREMIT:_FONE:TEXT
                EndIf
                M->A2_EST 	 := oFornece:_ENDEREMIT:_UF:TEXT
                M->A2_CEP	 := oFornece:_ENDEREMIT:_CEP:TEXT
                M->A2_INSCR  := oFornece:_IE:TEXT
                M->A2_TIPO   := Iif(Len(M->A2_CGC) == 11,'F','J' )
            EndIf

            M->A2_MUN	 := Alltrim(POSICIONE("CC2",1,XFILIAL("CC2")+M->A2_EST+M->A2_COD_MUN,"CC2_MUN"))
            M->A2_PAIS   := "105"
            M->A2_CODPAIS:= "01058"

            DEFINE MSDIALOG oDlg TITLE cCadastro FROM 9,0 TO TranslateBottom(.F.,28),80 OF oMainWnd
            aPos:={}
            oEnc01:= MsMGet():New("SA2",nReg ,nOpc,,,,,{0,,((oDlg:nClientHeight - 4)/2)-25,},,       ,        ,          ,cTudoOk ,oDlg, ,.F.)
            oEnc01:oBox:align:= CONTROL_ALIGN_ALLCLIENT
            dbSelectArea("SA2")
            ACTIVATE MSDIALOG oDlg ON INIT EnchoiceBar(oDlg,{|| Iif(Obrigatorio(oEnc01:aGets,oEnc01:aTela),(nOpca := 1,oDlg:End()),)},{|| nOpca := 0,oDlg:End()}) CENTER
            //									 	  	     	{|| IIF(AF030VLAUTO()					      ,(nOpca := 1,oDlg:End()),)}

            If nOpca == 1

                _aSa2New := {}
                DBSelectArea("SA2")
                For nX := 1 TO FCount()
                    If "A2_FILIAL" == ALLTRIM(FieldName(nX))
                        AaDd(_aSa2New,{FieldName(nX),_cFilSAX,nil})
                    ElseIf "A2_COD"  == ALLTRIM(FieldName(nX))//$ FieldName(nX) .AND. !("A2_COD_MUN" $ FieldName(nX))
                        AaDd(_aSa2New,{"A2_COD" ,M->A2_COD ,nil})
                    ElseIf "A2_LOJA"  == ALLTRIM(FieldName(nX))//$ FieldName(nX)
                        AaDd(_aSa2New,{"A2_LOJA",M->A2_LOJA,nil})
                        //ElseIf "A2_MUN" $ ALLTRIM(FieldName(nX))

                    ElseIf "A2_COD_MUN" == ALLTRIM(FieldName(nX))
                        AaDd(_aSa2New,{"A2_COD_MUN",M->A2_COD_MUN,nil})
                    Else
                        If TYPE(FieldName(nX))  == 'C'
                            _cCampA2 := FwNoAccent(CVALTOCHAR(M->&(FieldName(nX))))
                        ElseIf TYPE(FieldName(nX))  == 'N'
                            _cCampA2 := M->&(FieldName(nX))
                        Else
                            _cCampA2 := ""
                        EndIf
                        If !Empty(_cCampA2)
                            //If !Empty(M->&(FieldName(nX)))
                            If FieldName(nX) $ "A2_NOME|A2_NREDUZ|A2_END|A2_BAIRRO"
                                //TamSx3(FieldName(nX))[1]
                                //_cCampA2 := M->&(FieldName(nX))
                                _cCampA2 := UPPER(_cCampA2)
                                _cCampA2 := FwNoAccent(_cCampA2)
                                _cCampA2 := Substr(_cCampA2,1,TamSx3(FieldName(nX))[1])
                                AaDd(_aSa2New,{FieldName(nX),_cCampA2,nil})

                            Elseif !(FieldName(nX) $ "A2_CONTPRE|A2_RETISI")
                                //AaDd(_aSa2New,{FieldName(nX),M->&(FieldName(nX)),nil})
                                //_cCampA2 :=  M->&(FieldName(nX))
                                AaDd(_aSa2New,{FieldName(nX),_cCampA2,nil})
                            EndIf
                        EndIf
                    EndIf
                Next
                Begin Transaction
                    //lAutoErrNoFile:= .T.
                    lMsErroAuto := .F.
                    cErroExAut := ""
                    MSExecAuto({|x,y| Mata020(x,y)},_aSa2New,3) //Inclusao
                    If lMsErroAuto
                        MostraErro()
                        lMsErroAuto := .F.
                        //aErro := GetAutoGRLog()
                        //For nY := 1 To Len(aErro)
                        //	cErroExAut += CVALTOCHAR(aErro[nY]) + Chr(13)+Chr(10)//+ENTER
                        //Next nY
                        DisarmTransaction()

                        RecLock("SDS",.F.)
                        SDS->DS_DOCLOG := cErroExAut //
                        SDS->DS_STATUS := 'E'
                        SDS->DS_OK	   := ""
                        MsUnlock()
                    Else
                        If __lSX8
                            ConfirmSX8()
                        EndIf
                    EndIf
                End Transaction
            Else
                If __lSX8
                    RollBackSX8()
                EndIf
            EndIf
        EndIF
    Else
        If ValType(oFornece)  == "O"
            DbSelectArea("SA1")
            RegToMemory("SA1", .T., .F. )

            If lLojaFil
                If cTipo == "NFE"
                    cCnpj := oFornece:_CNPJ:TEXT+Space(Len(M->A1_CGC)-Len(oFornece:_CNPJ:TEXT))
                ElseIf cTipo == "CTE"
                    cCnpj := oFornece:_CNPJ:TEXT+Space(Len(M->A1_CGC)-Len(oFornece:_CNPJ:TEXT))
                EndIf
                DbSelectArea("SA1")
                dbSetOrder(3)
                If dbSeek(_cFilSAX+Substr(cCnpj,1,8))
                    M->A1_COD := SA1->A1_COD
                    M->A1_LOJA:= SA1->A1_LOJA
                    While !eof() .And. Substr(cCnpj,1,8) == Substr(SA1->A1_CGC,1,8)
                        M->A1_LOJA:= SOMA1(SA1->A1_LOJA)
                        DbSkip()
                    End
                    RestArea(aAreaSA1)
                ELSE
                    M->A1_COD 	:= IiF(Empty(M->A1_COD),GetSx8Num("SA1","A1_COD"),M->A1_COD)
                    M->A1_LOJA	:= IiF(Empty(M->A1_LOJA),"01",M->A1_LOJA)
                EndIf
                DbSelectArea("SA1")
                dbSetOrder(1)
                //DbGotop()
                If dbSeek(_cFilSAX+M->A1_COD)
                    While !eof() .And. M->A1_COD == SA1->A1_COD
                        If 	M->A1_LOJA == SA1->A1_LOJA
                            M->A1_LOJA:= SOMA1(SA1->A1_LOJA)
                        EndIf
                        DbSkip()
                    End
                EndIf
                RestArea(aAreaSA1)

            Else
                M->A1_COD 	:= IiF(Empty(M->A1_COD),GetSx8Num("SA1","A1_COD"),M->A1_COD)
                M->A1_LOJA	:= IiF(Empty(M->A1_LOJA),"01",M->A1_LOJA)
            EndIf

            If cTipo == "NFE"

                M->A1_NOME  := oFornece:_XNOME:TEXT+Space(Len(M->A1_NOME)-Len(oFornece:_XNOME:TEXT))
                If XmlChildEx(oFornece,"_XFANT") <> NIL
                    M->A1_NREDUZ := oFornece:_XFANT:TEXT+Space(Len(M->A1_NREDUZ)-Len(oFornece:_XFANT:TEXT))
                Else
                    M->A1_NREDUZ := M->A1_NOME
                EndIf
                M->A1_CGC	 := oFornece:_CNPJ:TEXT+Space(Len(M->A1_CGC)-Len(oFornece:_CNPJ:TEXT))
                M->A1_END	 := oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT
                M->A1_BAIRRO := oFornece:_ENDEREMIT:_XBAIRRO:TEXT
                M->A1_COD_MUN:= Substring(oFornece:_ENDEREMIT:_CMUN:TEXT,3,Len(oFornece:_ENDEREMIT:_CMUN:TEXT))
                If XmlChildEx(oFornece:_ENDEREMIT, "_FONE") <> NIL
                    M->A1_TEL 	 := oFornece:_ENDEREMIT:_FONE:TEXT
                EndIf
                M->A1_EST 	 := oFornece:_ENDEREMIT:_UF:TEXT
                M->A1_CEP	 := oFornece:_ENDEREMIT:_CEP:TEXT
                M->A1_INSCR  := oFornece:_IE:TEXT
                M->A1_PESSOA := Iif(Len(M->A1_CGC) == 11,'F','J' )
                M->A1_TIPO   := "F"
            ElseIf cTipo == "CTE"

                M->A1_NOME  := oFornece:_XNOME:TEXT+Space(Len(M->A1_NOME)-Len(oFornece:_XNOME:TEXT))
                If XmlChildEx(oFornece,"_XFANT") <> NIL
                    M->A1_NREDUZ := oFornece:_XFANT:TEXT+Space(Len(M->A1_NREDUZ)-Len(oFornece:_XFANT:TEXT))
                Else
                    M->A1_NREDUZ := M->A1_NOME
                EndIf
                M->A1_CGC	 := oFornece:_CNPJ:TEXT+Space(Len(M->A1_CGC)-Len(oFornece:_CNPJ:TEXT))
                M->A1_END	 := oFornece:_ENDEREMIT:_XLGR:TEXT+", "+oFornece:_ENDEREMIT:_NRO:TEXT
                M->A1_BAIRRO := oFornece:_ENDEREMIT:_XBAIRRO:TEXT
                M->A1_COD_MUN:= Substring(oFornece:_ENDEREMIT:_CMUN:TEXT,3,Len(oFornece:_ENDEREMIT:_CMUN:TEXT))
                If XmlChildEx(oFornece:_ENDEREMIT, "_FONE") <> NIL
                    M->A1_TEL 	 := oFornece:_ENDEREMIT:_FONE:TEXT
                EndIf
                M->A1_EST 	 := oFornece:_ENDEREMIT:_UF:TEXT
                M->A1_CEP	 := oFornece:_ENDEREMIT:_CEP:TEXT
                M->A1_INSCR  := oFornece:_IE:TEXT
                M->A1_PESSOA := Iif(Len(M->A1_CGC) == 11,'F','J' )
                M->A1_TIPO   := "F"
            EndIf

            M->A1_MUN	 := Alltrim(POSICIONE("CC2",1,XFILIAL("CC2")+M->A1_EST+M->A1_COD_MUN,"CC2_MUN"))
            M->A1_PAIS   := "105"
            M->A1_CODPAIS:= "01058"

            DEFINE MSDIALOG oDlg TITLE cCadastro FROM 9,0 TO TranslateBottom(.F.,28),80 OF oMainWnd
            aPos:={}
            oEnc01:= MsMGet():New("SA1",nReg ,nOpc,,,,,{0,,((oDlg:nClientHeight - 4)/2)-25,},,       ,        ,          ,cTudoOk ,oDlg, ,.F.)
            oEnc01:oBox:align:= CONTROL_ALIGN_ALLCLIENT
            dbSelectArea("SA1")
            ACTIVATE MSDIALOG oDlg ON INIT EnchoiceBar(oDlg,{|| Iif(Obrigatorio(oEnc01:aGets,oEnc01:aTela),(nOpca := 1,oDlg:End()),)},{|| nOpca := 0,oDlg:End()}) CENTER

            If nOpca == 1

                _aSa1_inc := {}
                DBSelectArea("SA1")
                For nX := 1 TO FCount()
                    If "_FILIAL"$FieldName(nX)
                        AaDd(_aSa1_inc,{FieldName(nX),_cFilSAX,nil})
                    ElseIf "_COD" $ FieldName(nX)
                        AaDd(_aSa1_inc,{"A1_LOJA",M->A1_LOJA,nil})
                    ElseIf "_LOJA" $ FieldName(nX)
                        AaDd(_aSa1_inc,{"A1_COD" ,M->A1_COD ,nil})
                    Else
                        If !Empty(M->&(FieldName(nX)))
                            AaDd(_aSa1_inc,{FieldName(nX),M->&(FieldName(nX)),nil})
                        EndIf
                    EndIf
                Next

                Begin Transaction
                    lAutoErrNoFile:= .T.//MostraErro()
                    lMsErroAuto := .F.
                    MSExecAuto({|x,y| Mata030(x,y)},_aSa1_inc,3) //Inclusao
                    If lMsErroAuto
                        lMsErroAuto := .F.
                        aErro := GetAutoGRLog()
                        For nY := 1 To Len(aErro)
                            cErroExAut += aErro[nY] +ENTER
                        Next nY
                        DisarmTransaction()

                        RecLock("SDS",.F.)
                        SDS->DS_DOCLOG := cErroExAut //
                        SDS->DS_STATUS := 'E'
                        SDS->DS_OK	   := ""
                        MsUnlock()
                    Else
                        If __lSX8
                            ConfirmSX8()
                        EndIf
                    EndIf
                End Transaction
            Else
                If __lSX8
                    RollBackSX8()
                EndIf
            EndIf
        EndIF
    EndIf
    RestArea(aArea)
    RestArea(aAreaSA1)
    RestArea(aAreaSA2)
Return
*/

User Function SDSINCSB1(cProduto,cProdSis,cDscPrXml,cNcmXml,cUnidade,cCodigo,cLoja)

    Local cB1Cod := ""
    Local lRet   := .F.
    Local aArea  := GetArea()
    Local cLocPad:= SuperGetMv( "MV_CMXML09" , .F. , "" ,  )//Alltrim(GetMv("MV_CMXML09"))
    Local cGrpPrd:= SuperGetMv( "MV_CMXML10" , .F. , "" ,  )//Alltrim(Getmv("MV_CMXML10"))
    Local cTpPad := SuperGetMv( "MV_CMXML11" , .F. , "" ,  )//Alltrim(Getmv("MV_CMXML11"))
    DeFault cProdSis := ""

    cB1Cod := Iif(Empty(cProdSis),&(SuperGetMv( "MV_CMXML12" , .F. , "" ,  )),cProdSis)   //Getmv("MV_CMXML12")

    DbSelectArea("SBM")
    DbSetOrder(1)
    If !DbSeek(xFilial("SBM")+cGrpPrd)
        If RecLock("SBM",.T.)
            SBM->BM_FILIAL := xFilial("SBM")
            SBM->BM_GRUPO  := cGrpPrd
            SBM->BM_DESC   := "GRUPO PADRAO"
            MSUnLock()
        EndIf
    EndIf

    DbSelectArea("SB1")
    DbSetOrder(1)
    If !DbSeek(_cFilSB1+cB1Cod)
        If RecLock("SB1",.T.)
            SB1->B1_FILIAL := _cFilSB1
            SB1->B1_COD    := cB1Cod//cProduto2
            SB1->B1_DESC   := ALLTRIM(UPPER(cDscPrXml))
            SB1->B1_POSIPI := cNcmXml
            SB1->B1_UM     := cUnidade
            SB1->B1_GRUPO  := cGrpPrd
            SB1->B1_LOCPAD := cLocPad
            SB1->B1_TIPO   := cTpPad
            MSUnLock()
            lRet := .t.
            If __lSX8
                ConfirmSX8()
            EndIf
            U_SDTSA5(cCodigo,cLoja,cProduto,SB1->B1_COD,.F.,ALLTRIM(UPPER(cDscPrXml)),SB1->B1_POSIPI,"N",SB1->B1_UM)
        Else
            If __lSX8
                RollBackSX8()
            EndIf
        EndIf
    EndIf

    If lRet
        If RecLock("SB9",.T.)
            SB9->B9_FILIAL := xFilial("SB9")
            SB9->B9_COD    := SB1->B1_COD
            SB9->B9_DATA   := dDataBase
            SB9->B9_LOCAL  := SB1->B1_LOCPAD
            MSUnLock()
        EndIf

        If RecLock("SB2",.T.)
            SB2->B2_FILIAL := xFilial("SB2")
            SB2->B2_LOCAL  := SB1->B1_LOCPAD
            SB2->B2_COD    := SB1->B1_COD
            MSUnLock()
        EndIf

    EndIf
    RestArea(aArea)

Return

User Function SDSSELFOR(_aFornec,cTabEmit) //AaDd(_aFornec,{cCodigo,cLoja,cNome,cRazao,cCGC})
    Local nOpcFor := 0
    //Local oOk  	:= LoadBitmap( GetResources(), "LBOK")
    //Local oNo  	:= LoadBitmap( GetResources(), "LBNO")
    Local _nFor	:= 0
    Local cCodigo := ""
    Local cLoja   := ""

    If Len(_aFornec) == 1
        cCodigo := _aFornec[1][1]
        cLoja   := _aFornec[1][2]
    ElseIf Len(_aFornec) == 0
        cCodigo := ""
        cLoja   := ""
    Else
        DEFINE MSDIALOG oDlgFor TITLE "Selecione o Fonecedor" FROM 000, 000  TO 200, 500 COLORS 0, 16777215 PIXEL

        @ 004, 004 LISTBOX oWBrowse1 Fields HEADER "Codigo","Loja","Nome","Razão Social","Cnpj/CPF" SIZE 240, 077 OF oDlgFor PIXEL ColSizes 50,50
        oWBrowse1:SetArray(_aFornec)
        oWBrowse1:bLine := {|| {;
            _aFornec[oWBrowse1:nAt,1],;
            _aFornec[oWBrowse1:nAt,2],;
            _aFornec[oWBrowse1:nAt,3],;
            _aFornec[oWBrowse1:nAt,4],;
            _aFornec[oWBrowse1:nAt,5];
            }}
        //DoubleClick event
        oWBrowse1:bLDblClick := {||_nFor :=oWBrowse1:nAt,nOpcFor := 1,oDlgFor:End(),;
            oWBrowse1:DrawSelect()}

        DEFINE SBUTTON oSButton1 FROM 085, 217 TYPE 01 OF oDlgFor ENABLE ACTION (_nFor :=oWBrowse1:nAt,nOpcFor := 1,oDlgFor:End())
        DEFINE SBUTTON oSButton2 FROM 085, 188 TYPE 02 OF oDlgFor ENABLE ACTION (nOpcFor := 2,oDlgFor:End())
        DEFINE SBUTTON oSButton3 FROM 085, 161 TYPE 11 OF oDlgFor ENABLE ACTION (_nFor :=oWBrowse1:nAt,SDSMANSA2(cTabEmit,_aFornec[_nFor][1],_aFornec[_nFor][2],4))
        DEFINE SBUTTON oSButton4 FROM 085, 133 TYPE 15 OF oDlgFor ENABLE ACTION (_nFor :=oWBrowse1:nAt,SDSMANSA2(cTabEmit,_aFornec[_nFor][1],_aFornec[_nFor][2],2))

        ACTIVATE MSDIALOG oDlgFor CENTERED

        If nOpcFor == 1
            cCodigo := _aFornec[_nFor][1]
            cLoja   := _aFornec[_nFor][2]
        ElseIf nOpcFor == 1
            cCodigo := _aFornec[1][1]
            cLoja   := _aFornec[1][2]
        ElseIf nOpcFor == 3

        EndIf
    EndIF
Return({cCodigo,cLoja})

Static Function SDSMANSA2(cTab,cCodigo,cLoja,nTipo)
    Local aAreaSa1 := SA1->(GetArea())
    Local aAreaSa2 := SA2->(GetArea())
    Default nTipo := 2 //2 - Visualizar // 4 - Alterar
    If cTab == "SA1"
        DbSelectArea("SA1")
        DbSetOrder(1)
        If DbSeek(_cFilSA1+cCodigo+cLoja)
            AxAltera(cTab, SA1->(RecNo()), nTipo)
        EndIf
    ElseIf cTab == "SA2"
        DbSelectArea("SA2")
        DbSetOrder(1)
        If DbSeek(_cFilSA2+cCodigo+cLoja)
            AxAltera(cTab, SA2->(RecNo()), nTipo)
        EndIf
    EndIf
    RestArea(aAreaSa1)
    RestArea(aAreaSa2)
Return

User Function SDSLegenda(cTipo,cStatus)
    Local aLegenda := {}
    Local aCores   := {}
    Local nPosSts  := 0
    Default cTipo  := "1" // 1 = Legenda ; 2 aCores ; 3  Stat
    Default cStatus:= " "

    If SDS->(FieldPos("DS_XMOD")) > 0  .And. SuperGetMv( "MV_CMXML28" , .F. , "" ,  ) == "S" //GetMV("MV_CMXML28") == "S" //DS_XMOD == 1 NF-E ; 2==CT-E
        aAdd(aLegenda,{ 'PMSEDT3'	,OemToAnsi("CT-e: Documento Gerado")})
        AaDd(aCores,{ 'SDS->DS_STATUS=="1"'		, 'PMSEDT3'})    //aAdd(aLegenda,{ 'PMSEDT3'   ,OemToAnsi("CT-e: Documento Gerado")})

        aAdd(aLegenda,{ 'PMSEDT4'	,OemToAnsi("CT-e: Documento com ocorrência")})
        AaDd(aCores,{ 'SDS->DS_STATUS=="2"'		, 'PMSEDT4'})    //aAdd(aLegenda,{ 'PMSEDT4'   ,OemToAnsi("CT-e: Documento com ocorrência")})

        aAdd(aLegenda,{ 'PMSEDT1'	,OemToAnsi("CT-e: Apto a gerar Pré Nota")})
        AaDd(aCores,{ 'SDS->DS_STATUS=="3"'		, 'PMSEDT1'})    //aAdd(aLegenda,{ 'PMSEDT1'   ,OemToAnsi("CT-e: Apto a gerar Pré Nota")})

        aAdd(aLegenda,{ 'BPMSEDT3E'	,OemToAnsi("CT-e: Cancelada")})
        AaDd(aCores,{ 'SDS->DS_STATUS=="4"'		, 'BPMSEDT3E'})    //aAdd(aLegenda,{ 'PMSEDT1'   ,OemToAnsi("CT-e: Apto a gerar Pré Nota")})
    EndIf

    aAdd(aLegenda,{'BR_VERMELHO',OemToAnsi("NF-e: Documento Gerado")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="P"'	 	, 'BR_VERMELHO'})//aAdd(aLegenda,{'BR_VERMELHO',OemToAnsi("Documento Gerado")})

    aAdd(aLegenda,{'BR_AZUL'    ,OemToAnsi("NF-e: Apto a gerar Doc. Entrada(Bonificação)")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="O"'		, 'BR_AZUL'})    //aAdd(aLegenda,{'BR_AZUL'    ,OemToAnsi("Apto a gerar Doc. Entrada(Bonificação)")})

    aAdd(aLegenda,{'BR_AMARELO' ,OemToAnsi("NF-e: Apto a gerar Pré Nota de Dev de Vendas")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="D"'		, 'BR_AMARELO'}) //aAdd(aLegenda,{'BR_AMARELO' ,OemToAnsi("Apto a gerar Pré Nota de Dev de Vendas")})

    aAdd(aLegenda,{'BR_CINZA'   ,OemToAnsi("NF-e: Apto a gerar Pré Nota de Beneficiamento")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="B"'		, 'BR_CINZA'})   //aAdd(aLegenda,{'BR_CINZA'   ,OemToAnsi("Apto a gerar Pré Nota de Beneficiamento")})

    aAdd(aLegenda,{'BR_PINK'    ,OemToAnsi("NF-e: Apto a gerar Doc. Entrada Compl. Preço")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="C"'		, 'BR_PINK'})    //aAdd(aLegenda,{'BR_PINK'    ,OemToAnsi("Apto a gerar Doc. Entrada Compl. Preço")})

    aAdd(aLegenda,{'BR_PRETO'	,OemToAnsi("NF-e: Documento com ocorrência")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="E"'		, 'BR_PRETO'})   //aAdd(aLegenda,{'BR_PRETO'   ,OemToAnsi("Documento com ocorrência")})

    aAdd(aLegenda,{'BR_CANCEL'  ,OemToAnsi("NF-e: Documento Cancelado SEFAZ pelo emitente")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="X"'		, 'BR_CANCEL'})  //aAdd(aLegenda,{'BR_CANCEL'  ,OemToAnsi("Documento Cancelado SEFAZ pelo emitente")})

    aAdd(aLegenda,{'BR_MARROM' 	,OemToAnsi("NF-e: Documento Não autorizado pela SEFAZ")})
    AaDd(aCores,{ 'SDS->DS_STATUS=="Z"'		, 'BR_MARROM'})  //aAdd(aLegenda,{'BR_MARROM'  ,OemToAnsi("Documento Não autorizado pela SEFAZ")})

    aAdd(aLegenda,{'BR_VERDE'   ,OemToAnsi("NF-e: Apto a gerar Pré Nota")})
    AaDd(aCores,{ 'SDS->DS_STATUS==" "'	, 'BR_VERDE'})   //aAdd(aLegenda,{'BR_VERDE'   ,OemToAnsi("Apto a gerar Pré Nota")})

    If cTipo == "1"
        BrwLegenda(cCadastro,OemToAnsi("Legenda"),aLegenda)
        Return
    ElseIf cTipo == "2"
        Return(aCores)
    ElseIf cTipo == "3"
        nPosSts := ASCAN(aCores,{|x|x[1] = 'SDS->DS_STATUS=="'+cStatus+'"'})
        Return(aLegenda[nPosSts])
    EndIf
Return


User Function BUSCSB1(cTipoNF,cCodigo,cLoja,cProduto)

    Local cRet := CriaVar("DT_COD")
    Local cTabela := If(cTipoNF # "N","SA7","SA5")
    Local cCampo1 := If(cTipoNF # "N","A7_PRODUTO","A5_PRODUTO")
    Local cCampo2 := If(cTipoNF # "N","A7_FILIAL","A5_FILIAL")
    Local cCampo3 := If(cTipoNF # "N","A7_CLIENTE","A5_FORNECE")
    Local cCampo4 := If(cTipoNF # "N","A7_LOJA","A5_LOJA")
    Local cCampo5 := If(cTipoNF # "N","A7_CODCLI","A5_CODPRF")
    Local cCampo6 := If(cTipoNF # "N","A7_MSBLQL","A5_MSBLQL")
    Local cQuery  := ""

    _cFilSB1	:= xFilial("SB1")

    cProduto := NoAcento(Alltrim(cProduto))
    cProduto := Iif(Len(cProduto)==TamSX3(cCampo5)[1],cProduto,cProduto+Space(TamSX3(cCampo5)[1]-Len(cProduto)))

    cQuery := "SELECT " +cCampo1 +" FROM " +RetSqlName(cTabela)+ " "+ cTabela
    cQuery += " INNER JOIN " +RetSqlName("SB1")+ " SB1 ON(SB1.D_E_L_E_T_ = '' AND " + cCampo1 + " = B1_COD AND B1_MSBLQL <> '1' )
    cQuery += " WHERE "+cTabela+".D_E_L_E_T_ = '' AND "
    cQuery += cCampo2 +" = '" +xFilial(cTabela) +"' AND "
    cQuery += cCampo3 +" = '" +cCodigo +"' AND "
    cQuery += cCampo4 +" = '" +cLoja +"' AND "
    cQuery += cCampo5 +" = '" +cProduto +"'"

    If cTipoNF # "N"
        If SA7->(FieldPos(cCampo6)) > 0
            cQuery += "AND "+ cCampo6 +" <> '1'"
        EndIf
    Else
        If SA5->(FieldPos(cCampo6)) > 0
            cQuery += "AND "+ cCampo6 +" <> '1'"
        EndIf
    EndIf
    If Select("TRB") > 0
        TRB->(dbCloseArea())
    EndIf

    TcQuery cQuery new Alias "TRB"

    If !TRB->(EOF())
        cRet := TRB->(&cCampo1)
        DbSelectArea("SB1")
        DbSetOrder(1)
        If !DbSeek(_cFilSB1+cRet)
            cRet := CriaVar("DT_COD")
        EndIf
    Else
        cRet := CriaVar("DT_COD")//cProduto2	:= cProduto+Space(15-Len(cProduto))
    EndIf

    TRB->(dbCloseArea())

Return (cRet)

static FUNCTION NoAcento(cString)
    Local cChar  := ""
    Local nX     := 0
    Local nY     := 0
    Local cVogal := "aeiouAEIOU"
    Local cAgudo := "áéíóú"+"ÁÉÍÓÚ"
    Local cCircu := "âêîôû"+"ÂÊÎÔÛ"
    Local cTrema := "äëïöü"+"ÄËÏÖÜ"
    Local cCrase := "àèìòù"+"ÀÈÌÒÙ"
    Local cTio   := "ãõÃÕ"
    Local cCecid := "çÇ"
    Local cMaior := "&lt;"
    Local cMenor := "&gt;"

    For nX:= 1 To Len(cString)
        cChar:=SubStr(cString, nX, 1)
        IF cChar$cAgudo+cCircu+cTrema+cCecid+cTio+cCrase
            nY:= At(cChar,cAgudo)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr(cVogal,nY,1))
            EndIf
            nY:= At(cChar,cCircu)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr(cVogal,nY,1))
            EndIf
            nY:= At(cChar,cTrema)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr(cVogal,nY,1))
            EndIf
            nY:= At(cChar,cCrase)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr(cVogal,nY,1))
            EndIf
            nY:= At(cChar,cTio)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr("aoAO",nY,1))
            EndIf
            nY:= At(cChar,cCecid)
            If nY > 0
                cString := StrTran(cString,cChar,SubStr("cC",nY,1))
            EndIf
        Endif
    Next

    If cMaior$ cString
        cString := strTran( cString, cMaior, "" )
    EndIf
    If cMenor$ cString
        cString := strTran( cString, cMenor, "" )
    EndIf

    cString := StrTran( cString, CRLF, " " )

    For nX:=1 To Len(cString)
        cChar:=SubStr(cString, nX, 1)
        If (Asc(cChar) < 32 .Or. Asc(cChar) > 123) .and. !cChar $ '|'
            cString:=StrTran(cString,cChar,".")
        Endif
    Next nX
Return cString

/*
User Function COMXCFG()
Local oDlgCFG
Local oParView,oParEdit,oParFol,oParGrp,oParam
Local _aParam := BuscaPar()//{{"","",""}}

Local oAssGRP,oAcessos,oGrpView ,oGrpEdit,oGrpDel,oGrpAdd
Local oCFgColse
Local _aAcessos := {{"","",""}}
Local lAcesso 	:= SuperGetMv( "MV_CMXML14" , .F. , "" ,  )=="S" //GetMv("MV_CMXML14") == "S"
Local bActView  := 'U_ViewSx6(_aParam[oParam:nAt,1],_aParam[oParam:nAt,3],_aParam[oParam:nAt,2],"Visualizar - "	,.f.) '
Local bActEdit  := 'U_ViewSx6(_aParam[oParam:nAt,1],_aParam[oParam:nAt,3],_aParam[oParam:nAt,2],"Editar - "		,.T.),_aParam[oParam:nAt,3] := GetMV(_aParam[oParam:nAt,1] )'

DEFINE MSDIALOG oDlgCFG TITLE "Configurações" FROM 000, 000  TO 300, 500 COLORS 0, 16777215 PIXEL
    If lAcesso
	@ 001, 001 FOLDER oParFol SIZE 248, 132 OF oDlgCFG ITEMS "Parametros","Acessos" COLORS 0, 14215660 PIXEL
    Else
	@ 001, 001 FOLDER oParFol SIZE 248, 132 OF oDlgCFG ITEMS "Parametros" COLORS 0, 14215660 PIXEL
    EndIf

@ 017, 001 GROUP oParGrp TO 118, 243 OF oParFol:aDialogs[1] COLOR 0, 16777215 PIXEL

DEFINE SBUTTON oParView FROM 002, 002 TYPE 15 OF oParFol:aDialogs[1] ENABLE  ACTION (U_ViewSx6(_aParam[oParam:nAt,1],_aParam[oParam:nAt,3],_aParam[oParam:nAt,2],"Visualizar - "	,.f.))

    If FwIsAdmin() .Or. (lAcesso .And. VerAcess(7))
	DEFINE SBUTTON oParEdit FROM 002, 033 TYPE 11 OF oParFol:aDialogs[1] ENABLE ACTION (U_ViewSx6(_aParam[oParam:nAt,1],_aParam[oParam:nAt,3],_aParam[oParam:nAt,2],"Editar - "		,.T.),_aParam[oParam:nAt,3] := GetMV(_aParam[oParam:nAt,1] ))
    EndIf

@ 022, 003 LISTBOX oParam Fields HEADER "Paramentro","Descricaçao","Conteúdo" ;
SIZE 237, 094 OF oParFol:aDialogs[1] COLORS 0, 16777215 PIXEL
//VAR nParamentros ITEMS {"Paramentro","Descricaçao","Conteúdo"} ;

oParam:SetArray(_aParam)
oParam:bLine := {|| {;
_aParam[oParam:nAt,1],;
_aParam[oParam:nAt,2],;
_aParam[oParam:nAt,3];
}}
//DoubleClick event
oParam:bLDblClick := {|| U_ViewSx6(_aParam[oParam:nAt,1],_aParam[oParam:nAt,3],_aParam[oParam:nAt,2],"Visualizar - "	,.f.) , oParam:DrawSelect()}

    If lAcesso
	@ 017, 001 GROUP oAssGRP TO 118, 243 OF oParFol:aDialogs[2] COLOR 0, 16777215 PIXEL
	DEFINE SBUTTON oGrpView FROM 002, 002 TYPE 15 OF oParFol:aDialogs[2] ENABLE
        If FwIsAdmin() .Or. (lAcesso .And. VerAcess(7))
		DEFINE SBUTTON oGrpEdit FROM 002, 033 TYPE 11 OF oParFol:aDialogs[2] ENABLE
		DEFINE SBUTTON oGrpAdd  FROM 002, 065 TYPE 04 OF oParFol:aDialogs[2] ENABLE
		DEFINE SBUTTON oGrpDel  FROM 002, 096 TYPE 03 OF oParFol:aDialogs[2] ENABLE
        EndIf
	@ 022, 003 LISTBOX oAcessos Fields HEADER "Tipo","Descrição","Situação" ;
	SIZE 237, 094 OF oParFol:aDialogs[2] COLORS 0, 16777215 PIXEL
	//VAR nAcessos ITEMS {"Tipo","Descrição","Situação"} ;
	
	oAcessos:SetArray(_aAcessos)
	oAcessos:bLine := {|| {;
	_aAcessos[oAcessos:nAt,1],;
	_aAcessos[oAcessos:nAt,2],;
	_aAcessos[oAcessos:nAt,3];
	}}
	//DoubleClick event
	oAcessos:bLDblClick := {|| oAcessos:DrawSelect()}
    EndIf

@ 135, 211 BUTTON oCFgColse PROMPT "Fechar" SIZE 037, 012 OF oDlgCFG ACTION (oDlgCFG:End()) PIXEL

ACTIVATE MSDIALOG oDlgCFG CENTERED

Return
*/
/*
Static Function BuscaPar()

Local aPar   := {}  //"Paramentro","Descricaçao","Conteúdo"
Local aArea  := GetArea()
Local aAreaSx6:= Sx6->(GetArea())
//Local aMVRet := {}
Local cDesc  := ""

dbSelectArea("SX6")
dbSetOrder(1)
//DbGoTop()
    If dBSeek(xFilial("SDS")+"MV_CMXML01" )
        While SX6->(!EOF()) .AND. X6_VAR >= "MV_CMXML01" .AND. X6_VAR <= "MV_CMXMLZZ"
		cDesc :=  SX6->X6_DESCRIC + SX6->X6_DESC1 + SX6->X6_DESC2 //X6Descric()
		AaDd(aPar,{SX6->X6_VAR,cDesc,X6Conteud()})
		SX6->(dBSkip())
        End
    EndIf

    If Len(aPar) == 0
	dbSelectArea("SX6")
	dbSetOrder(1)
	//DbGoTop()
        If dBSeek("  MV_CMXML01" )
            While SX6->(!EOF()) .AND. X6_VAR >= "MV_CMXML01" .AND. X6_VAR <= "MV_CMXMLZZ"
			cDesc :=  SX6->X6_DESCRIC + SX6->X6_DESC1 + SX6->X6_DESC2 //X6Descric()
			AaDd(aPar,{SX6->X6_VAR,cDesc,X6Conteud()})
			//AaDd(aPar,{SX6->X6_VAR,X6Descric(),X6Conteud()})
			SX6->(dBSkip())
            End
        EndIf
    EndIf
    If Len(aPar) == 0
	AaDd(aPar,{"","",""})
    EndIf
RestArea(aArea)
RestArea(aAreaSx6)
Return(aPar)
*/
/*
Static Function VerConfig(cTipo)
    Local _cAlias  := "CFG"
    Local cArq     := _cAlias+SM0->M0_CODIGO+SM0->M0_CODFIL
    Local cLocal   := GetPvProfString(GetEnvServer(),"StartPath","ERROR", cIniFile )+'NFE\'+SM0->M0_CGC
    Local cNomeArq := cLocal+'\'+cArq
    Local aStru    := {}
    Local aStruAtu := {}
    //Local aRetUser := AllUsers()

    Default cTipo := "A"

    If cTipo == "A"

        AAdd( aStru, {"CFG_TIPO"	,"C", 01, 0} )
        AAdd( aStru, {"CFG_USER"	,"C", 06, 0} )
        AAdd( aStru, {"CFG_GERAR"	,"C", 01, 0} )
        AAdd( aStru, {"CFG_EDITAR"	,"C", 01, 0} )
        AAdd( aStru, {"CFG_EXCLUI"	,"C", 01, 0} )
        AAdd( aStru, {"CFG_EXPXML"	,"C", 01, 0} )
        AAdd( aStru, {"CFG_CONSUL"  ,"C", 01, 0} )
        AAdd( aStru, {"CFG_IMPLOT"  ,"C", 01, 0} )
        AAdd( aStru, {"CFG_IMPMAN"  ,"C", 01, 0} )
        AAdd( aStru, {"CFG_PARAM"   ,"C", 01, 0} )
        //AAdd( aStru, {"CFG_VERSAO"  ,"C", 06, 0} )
        //AAdd( aStru, {"CFG_AUT"     ,"C", 32, 0} )
        //AAdd( aStru, {"CFG_HASH"    ,"C", 32, 0} )

        If Select(_cAlias)!=0
            aStruAtu := &(_cAlias)->(dbStruct())
            If Len(aStruAtu) != Len(aStru)
                //Dbselectarea(_cAlias)
                //dbCloseArea(_cAlias)
                (_cAlias)->(DbCloseArea())
                fErase( cNomeArq+GetDBExtension())
                fErase( cNomeArq+OrdBagExt() )
            EndIf
        EndIf

        If !File(cNomeArq+GetDBExtension())
            dbCreate(cNomeArq+GetDBExtension(), aStru ,__LocalDriver)
        EndIf

        If Select(_cAlias)==0
            //dbUseArea( .t., __LocalDriver, cNomeArq, "CFG", .f., .f. )
            dbUseArea(.T., __LocalDriver, cNomeArq+GetDBExtension(), "CFG", .T., .F.)
            //USE &cNomeArq "CFG" Trb  NEW
        EndIf

        dbSelectArea("CFG")
        IndRegua("CFG",cNomeArq+OrdBagExt(),"CFG_TIPO+CFG_USER",,,"Selecionando Registros...") //"Selecionando Registros..."
        //dbSetIndex( cNomeArq +OrdBagExt())
        DbGoTop()

        If Eof() .And. Bof()
            RecLock("CFG",.T.)
            CFG->CFG_TIPO  	:= "G"
            CFG->CFG_USER	:= "000000"
            CFG->CFG_GERAR  := "S" //1
            CFG->CFG_EDITAR	:= "S" //2
            CFG->CFG_EXCLUI	:= "S" //3
            CFG->CFG_EXPXML	:= "S" //4
            CFG->CFG_CONSUL	:= "S" //5
            CFG->CFG_IMPLOT	:= "S" //6
            CFG->CFG_IMPMAN	:= "S" //7
            CFG->CFG_PARAM	:= "S" //8
            MsUnlock("CFG")
        EndIf
    Else

        If Select(_cAlias)!=0
            //Dbselectarea(_cAlias)
            //dbCloseArea(_cAlias)
            (_cAlias)->(DbCloseArea())
        EndIf

    EndIf

Return
*/
/*
User Function VerAcess(nTipo)

    Local lRet 		:= SuperGetMv( "MV_CMXML14" , .F. , "" ,  )=="N" //GetMv("MV_CMXML14") == "N"
    Local aRetUser 	:= UsrRetGrp ( cUserName, RetCodUsr())
    Local _x
    If !lRet
        VerConfig("A")
        If FwIsAdmin()
            lRet := .T.
        EndIf

        If !lRet
            dbSelectArea("CFG")
            DbGotop()
            If DbSeek("U"+RetCodUsr()) //"CFG_TIPO+CFG_USER"
                lRet := .T.
            EndIf
        EndIf

        If !lRet
            DbSelectArea("CFG")
            DbGotop()
            For _x:= 1 To Len(aRetUser)
                If !lRet
                    If DbSeek("G"+aRetUser[_x]) //"CFG_TIPO+CFG_USER"
                        lRet := .T.
                    EndIf
                EndIf
            Next
        EndIf
        VerConfig("F")
    EndIf

Return(lRet)
*/

/*User Function ViewSx6(cPar,cCont,cDescri,cTitulo,lAlt)
Local oGroup1,oSay1,oSay2,oSay3,oPar,oCont,oDescri
Local oSButton1,oSButton2
Local oDlgSx6
Local nOpt := 0
Default cTitulo := ""
Default lAlt	:= .F.

DEFINE MSDIALOG oDlgSx6 TITLE cTitulo +"Parametro" FROM 000, 000  TO 200, 400 COLORS 0, 16777215 PIXEL

SET MESSAGE OF oDlgSx6 COLORS 0, 14215660
TMsgItem():New(oDlgSx6:oMsgBar,"",33,,,,.T.,{||})
TMsgItem():New(oDlgSx6:oMsgBar,Dtoc(dDatabase),33,,,,.T.,{||})
TMsgItem():New(oDlgSx6:oMsgBar,cUserName,33,,,,.T.,{||})

@ 002, 003 GROUP oGroup1 TO 068, 196 OF oDlgSx6 COLOR 0, 16777215 PIXEL
@ 009, 011 SAY oSay1 PROMPT "Parametro:" SIZE 027, 007 OF oDlgSx6 COLORS 0, 16777215 PIXEL
@ 008, 041 MSGET oPar VAR cPar SIZE 151, 010 OF oDlgSx6 COLORS 0, 16777215 WHEN .F. PIXEL
@ 021, 008 SAY oSay2 PROMPT "Conteúdo:" SIZE 027, 007 OF oGroup1 COLORS 0, 16777215 PIXEL
@ 020, 041 MSGET oCont VAR cCont SIZE 151, 010 OF oDlgSx6 COLORS 0, 16777215 WHEN lAlt PIXEL
@ 034, 008 SAY oSay3 PROMPT "Descrição:" SIZE 027, 007 OF oGroup1 COLORS 0, 16777215 PIXEL
@ 033, 041 GET oDescri VAR cDescri OF oDlgSx6 MULTILINE SIZE 150, 033 COLORS 0, 16777215 HSCROLL WHEN .F. PIXEL

    If lAlt
	DEFINE SBUTTON oSButton1 FROM 072, 142 TYPE 01 OF oDlgSx6 ENABLE ACTION (nOpt:= 1,oDlgSx6:End())
    EndIf

DEFINE SBUTTON oSButton2 FROM 072, 170 TYPE 02 OF oDlgSx6 ENABLE ACTION oDlgSx6:End()

ACTIVATE MSDIALOG oDlgSx6 CENTERED

    If nOpt == 1
	PUTMV( cPar, cCont )
    EndIf

Return
*/
User Function COMXRSC(cStrXML)

    Local aPesq		:= {"Ã?",CHR(129),CHR(141),CHR(143),CHR(144),CHR(157)}		// Caracteres especiais nao reconhecidos pela funcao EncodeUTF8 - Melhor visualizado com fonte MS LineDraw
    Local nX		:= 0
//Local cXML   := ""
    Local cXMLOri:= ""
    Default cStrXML := ""
    Static lConvAsc	:= FindFunction("ConvAsc")

    If !Empty(cStrXML)
        cXMLOri := cStrXML

        If SubStr(cXMLOri,1,1) != "<"
            nPosPesq := At("<",cXMLOri)
            cXMLOri  := SubStr(cXMLOri,nPosPesq,Len(cXMLOri))	// Remove caracteres estranhos antes da abertura da tag inicial do arquivo
        EndIf

        cStrXML := DecodeUTF8(cStrXML)

        If Empty(cStrXML)
            cStrXML := cXMLOri
        EndIf

        If lConvAsc
            cStrXML := ConvAsc(cStrXML) //remove acentuação
        EndIf

        // Remove caracteres
        For nX := 1 To Len(aPesq)
            cStrXML := StrTran(cStrXML, aPesq[nX])
        Next nX
        cStrXML := EncodeUtf8(cStrXML)
    EndIf

Return cStrXML

User Function XMLMail(_cSubject, _cBody, _cMailTo, _cCC, _cAnexo, _cConta, _cSenha ,lJob,lWeb,lLote)
    Local _cMailS		:= SuperGetMv( "MV_CMXML03" , .F. , "" ,  )//GetMv("MV_CMXML03")
    Local _cAccount		:= SuperGetMv( "MV_CMXML04" , .F. , "" ,  )//GetMV("MV_CMXML04")
    Local _cPass		:= SuperGetMv( "MV_CMXML05" , .F. , "" ,  )//GetMV("MV_CMXML05")
    Local _cSenha2		:= SuperGetMv( "MV_CMXML06" , .F. , "" ,  )//GetMV("MV_CMXML06")
    Local _cUsuario2	:= SuperGetMv( "MV_CMXML04" , .F. , "" ,  )//GetMV("MV_CMXML04")
    Local lAuth			:= SuperGetMv( "MV_CMXML07" , .F. , "" ,  )//GetMv("MV_CMXML07",,.F.)

    Default lJob := .f.
    Default lWeb := .f.
    Default lLote:= .f.
    If !Empty(_cMailS)
        Connect Smtp Server _cMailS Account _cAccount Password _cPass RESULT lResult

        If lAuth		// Autenticacao da conta de e-mail
            lResult := MailAuth(_cUsuario2, _cSenha2)
            If !lResult
                If lJob .Or. lWeb .Or. lLote
                    ConOut(Replicate("=",80))
                    ConOut("Parametros de envio de email não configurados")
                    ConOut(Replicate("=",80))
                Else
                    Alert("Não foi possivel autenticar a conta - " + _cUsuario2)	//É melhor a mensagem aparecer para o usuário do que no console ou no log.txt - Poliester
                EndIf
                Return()
            EndIf
        EndIf

        _xx := 0

        lResult := .F.

        While !lResult

            If !Empty(_cAnexo)
                Send Mail From _cAccount To _cMailTo CC _cCC Subject _cSubject Body _cBody ATTACHMENT _cAnexo RESULT lResult
            Else
                Send Mail From _cAccount To _cMailTo CC _cCC Subject _cSubject Body _cBody RESULT lResult
            Endif

            _xx++
            if _xx > 2
                Exit
            Else
                Get Mail Error cErrorMsg
                ConOut(cErrorMsg)
            EndIf
        End
    Else
        If lJob .Or. lWeb .Or. lLote
            ConOut(Replicate("=",80))
            ConOut("Parametros de envio de email não configurados")
            ConOut(Replicate("=",80))
        Else
            Alert("Parametros de envio de email não configurados. Contate o Administrador do Sistema")	//É melhor a mensagem aparecer para o usuário do que no console ou no log.txt - Poliester
        EndIf

    EndIf

Return

User Function CMXMLX1(cPerg)
    Local aHelp:= {}
/*PutSX1 - Criação de pergunta no arquivo SX1 ( < cGrupo>, < cOrdem>, < cPergunt>, < cPergSpa>, < cPergEng>, < cVar>, < cTipo>, < nTamanho>, [ nDecimal], [ nPreSel], < cGSC>, [ cValid], [ cF3], [ cGrpSXG], [ cPyme], < cVar01>, [ cDef01], [ cDefSpa1], [ cDefEng1], [ cCnt01], [ cDef02], [ cDefSpa2], [ cDefEng2], [ cDef03], [ cDefSpa3], [ cDefEng3], [ cDef04], [ cDefSpa4], [ cDefEng4], [ cDef05], [ cDefSpa5], [ cDefEng5], [ aHelpPor], [ aHelpEng], [ aHelpSpa], [ cHelp] )*/
//U_PutSx1(cPerg,"01","Da Nota Fiscal ?		"	 	,"","","MV_CH1","C",9,0,0,"G","",""		,"","","MV_PAR01","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"02","Ate a Nota Fiscal ?	"	 	,"","","MV_CH2","C",9,0,0,"G","",""		,"","","MV_PAR02","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"03","Da Serie ?           "		,"","","MV_CH3","C",3,0,0,"G","",""		,"","","MV_PAR03","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"04","Ate Serie ?          "		,"","","MV_CH4","C",3,0,0,"G","",""		,"","","MV_PAR04","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"05","Fornecedor De ?      "		,"","","MV_CH5","C",6,0,0,"G","",""		,"","","MV_PAR05","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"06","Fornecedor Ate ?     "		,"","","MV_CH6","C",6,0,0,"G","",""		,"","","MV_PAR06","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"07","Dt Emissao Inicial ? " 		,"","","MV_CH7","D",8,0,0,"G","",""		,"","","MV_PAR07","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"08","Dt Emissao Final ?   " 		,"","","MV_CH8","D",8,0,0,"G","",""		,"","","MV_PAR08","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"09","Dt Imp. Inicial ?	" 		,"","","MV_CH9","D",8,0,0,"G","",""		,"","","MV_PAR09","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"10","Dt Imp. Final ? 		" 		,"","","MV_CHA","D",8,0,0,"G","",""		,"","","MV_PAR10","","","",""," "," "," "," "," "," "," "," ","","","","")
//U_PutSx1(cPerg,"11","Mostra Gerados ?     " 		,"","","MV_CHB","N",1,0,0,"C","",""		,"","","MV_PAR11","Sim","","","","Não",""," "," ","","","","","","","","")

    AaDd(aHelp,"'PrdXForn' = Rotina trabalha com ")
    AaDd(aHelp,"  amarração produto X fornecedor ")
    AaDd(aHelp,"                                 ")
    AaDd(aHelp,"'Produto' = Rotina inclui        ")
    AaDd(aHelp,"  produtos com base no xml       ")
    AaDd(aHelp,"  e amarração de produto X 	     ")
    AaDd(aHelp,"  fornecedor. Ver Paramentros:   ")
    AaDd(aHelp,"  MV_CMXML09,MV_CMXML10,         ")
    AaDd(aHelp,"  MV_CMXML11,MV_CMXML12          ")
    AaDd(aHelp,"                                 ")
    AaDd(aHelp,"'Nenhuma' = Rotina NÃO inclui    ")
    AaDd(aHelp,"  produtos com base no xml e     ")
    AaDd(aHelp,"  NÃO INCLUI amarração de produto")
    AaDd(aHelp,"  X fornecedor. NÃO apresanta    ")
    AaDd(aHelp,"  Mensagem de inconsitencia de   ")
    AaDd(aHelp,"  produto                        ")
    AaDd(aHelp,"                                 ")

    AaDd(aHelp,"------------Atenção--------------")
    AaDd(aHelp,"A utilização desta pergunta      ")
    AaDd(aHelp,"depende da configuração dos      ")
    AaDd(aHelp,"paramentro'MV_CMXML25' e         ")
    AaDd(aHelp,"'MV_CMXML26' pelo adminstrador   ")
    AaDd(aHelp,"do Sistema.                      ")

//U_PutSx1(cPerg,"12","Amarração produto?   " 		,"","","MV_CHC","N",1,0,0,"C","",""		,"","","MV_PAR12","PrdXForn","PrdXForn","PrdXForn","","Produto","Produto","Produto","Nenhuma","Nenhuma","Nenhuma","","","","","","",aHelp,aHelp,aHelp)

    Pergunte(cPerg,.f.)
Return
/*
User Function CMXMLX6()
    If !ExisteSX6("MV_CMXML01")
        CriarSX6("MV_CMXML01","C","Email ADMIN/Remetente Importação XML!","ricardo@bjsoft.com.br")
    EndIf

    If !ExisteSX6("MV_CMXML02")
        CriarSX6("MV_CMXML02","C","Email Erros Importação XML!","ricardo@bjsoft.com.br")
    EndIf

    If !ExisteSX6("MV_CMXML03")
        CriarSX6("MV_CMXML03","C","Nome do Servidor de Envio de E-mail utilizado",GetMv("MV_RELSERV"))
    EndIf

    If !ExisteSX6("MV_CMXML04")
        CriarSX6("MV_CMXML04","C","Conta a ser utilizada no envio de E-Mail",GetMV("MV_RELACNT"))
    EndIf

    If !ExisteSX6("MV_CMXML05")
        CriarSX6("MV_CMXML05","C","E-mail utilizado no campo FROM no envio",GetMV("MV_RELFROM"))
    EndIf

    If !ExisteSX6("MV_CMXML06")
        CriarSX6("MV_CMXML06","C","Senha da Conta de E-Mail para envio",GetMV("MV_RELPSW"))
    EndIf

    If !ExisteSX6("MV_CMXML07")
        CriarSX6("MV_CMXML07","L","Servidor de EMAIL necessita de Autenticacao?")//,SuperGetMV("MV_RELAUTH"))
    EndIf

    If !ExisteSX6("MV_CMXML08")
        CriarSX6("MV_CMXML08","C","Importa notas emitidas para outro CNPJ?(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML09")
        CriarSX6("MV_CMXML09","C","Armazem de estoque, para criação de produto","01")
    EndIf

    If !ExisteSX6("MV_CMXML10")
        CriarSX6("MV_CMXML10","C","Grupo de produto padrão.","0000")
    EndIf

    If !ExisteSX6("MV_CMXML11")
        CriarSX6("MV_CMXML11","C","Tipo de produto padrão.","PA")
    EndIf

    If !ExisteSX6("MV_CMXML12")
        CriarSX6("MV_CMXML12","C","Regra de codigo de Produto.",'GetSx8Num("SB1","B1_COD")')
    EndIf

    If !ExisteSX6("MV_CMXML13")
        _cResp := "N"
        _cUrl  := Alltrim(GetMv("MV_SPEDURL"))
        If Alltrim(_cUrl) != "http://" .And. !Empty(_cUrl)
            _cResp := "S"
        EndIf
        CriarSX6("MV_CMXML13","C","Consulta XML. Necessario TSS configurado.(S/N)", _cResp)
    EndIf

    If !ExisteSX6("MV_CMXML14")
        CriarSX6("MV_CMXML14","C","Usa controle de acesso na rotina de importação(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML15")
        CriarSX6("MV_CMXML15","C","Gera Pre-Nota para XML com dados ja amarrados no sistema!(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML16")
        CriarSX6("MV_CMXML16","C","Identifica os CFOPs de venda que serão tratados como bonificação na importação dos XML de NFe. EX: 6102*6103*5102*2910","")
    EndIf

    If !ExisteSX6("MV_CMXML17")
        CriarSX6("MV_CMXML17","C","Identifica os CFOPs de venda que serão tratados como beneficiamento na importação dos XML de NFe.EX: 6102*6103*5102*2910","")
    EndIf

    If !ExisteSX6("MV_CMXML18")
        CriarSX6("MV_CMXML18","C","Identifica os CFOPs de venda que serão tratados como devolução na importação dos XML de NFe.EX: 6102*6103*5102*2910","")
    EndIf

    If !ExisteSX6("MV_CMXML19")
        CriarSX6("MV_CMXML19","C","Indica os CFOPs de retorno de beneficiamento de devolução, caso o parâmetro MV_PCNFE apresente conteúdo igual a .T.","")
    EndIf

    If !ExisteSX6("MV_CMXML20")
        CriarSX6("MV_CMXML20","C","Exibe botoes com Imagen(I) ou texto(T)","I")
    EndIf

    If !ExisteSX6("MV_CMXML21")
        CriarSX6("MV_CMXML21","C","Exibe erro de execauto para processamento individual(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML22")
        CriarSX6("MV_CMXML22","C","Integração com pedido de Compras(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML23")
        CriarSX6("MV_CMXML23","C","Mostra parametros na abertura da Rotina(S/N)","N")
    EndIf

    If !ExisteSX6("MV_CMXML24")
        CriarSX6("MV_CMXML24","C","Importa XML cancelado na SEFAZ(S/N).","S")
    EndIf

    If !ExisteSX6("MV_CMXML25")
        CriarSX6("MV_CMXML25","C","Considera paramentro 'Amarração produto?(MV_PAR12)'(S/N) Caso não Preencher 'MV_CMXML26'.","S")
        //PutSx1(cPerg,"12","Amarração produto?    " 		,"","","MV_CHC","N",1,0,0,"C","",""		,"","","MV_PAR12","PrdXForn","PrdXForn","PrdXForn","","Produto","Produto","Produto","Nenhuma","Nenhuma","Nenhuma","","","","","","")
    EndIf

    If !ExisteSX6("MV_CMXML26")
        CriarSX6("MV_CMXML26","N","Resposta padrão paramentro 'Amarração produto?(MV_PAR12)' 'PrdXForn'=1,'Produto'=2,'Nenhuma'=3","1")//"PrdXForn","Produto","Nenhuma"
    EndIf

    If SDS->(FieldPos("DS_XNOME")) > 0 .And. SDS->(FieldPos("DS_XFANT")) > 0
        If !ExisteSX6("MV_CMXML27")
            CriarSX6("MV_CMXML27","C","Monstra na listagem inicial, Razão Social(R), Nome Fantasia(F) ou Ambos(T) ","T")//"PrdXForn","Produto","Nenhuma"
        EndIf
    EndIf

    If !ExisteSX6("MV_CMXML28")
        CriarSX6("MV_CMXML28","C","Importa CTE?(S=Sim;N=Não)","S")//"PrdXForn","Produto","Nenhuma"
    EndIf

    If !ExisteSX6("MV_CMXML29")
        CriarSX6("MV_CMXML29","C","Usa regra FILIAL/LOJA para cadastro de Fornecedor?(S=Sim;N=Não)","S")//"PrdXForn","Produto","Nenhuma"
    EndIf

Return
*/
/*/
    ÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜÜ
    ±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
    ±±ÚÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄ¿±±
    ±±³Programa  ³GetIdEnt  ³ Autor ³Eduardo Riera          ³ Data ³18.06.2007³±±
    ±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄ´±±
    ±±³Descri‡…o ³Obtem o codigo da entidade apos enviar o post para o Totvs  ³±±
    ±±³          ³Service                                                     ³±±
    ±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
    ±±³Retorno   ³ExpC1: Codigo da entidade no Totvs Services                 ³±±
    ±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
    ±±³Parametros³Nenhum                                                      ³±±
    ±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÂÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
    ±±³   DATA   ³ Programador   ³Manutencao efetuada                         ³±±
    ±±ÃÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÅÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ´±±
    ±±³          ³               ³                                            ³±±
    ±±ÀÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÁÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ±±
    ±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±±
    ßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßßß
/*/
User Function COMXGETID()//WSAT01GetIdEnt()

    Local aArea  := GetArea()
    Local cIdEnt := ""
    Local cURL   := PadR(GetNewPar("MV_SPEDURL","http://"),250)
    Local oWs
//ÚÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ¿
//³Obtem o codigo da entidade                                              ³
//ÀÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÙ
    oWS := WsSPEDAdm():New()
    oWS:cUSERTOKEN := "TOTVS"

    oWS:oWSEMPRESA:cCNPJ       := IIF(SM0->M0_TPINSC==2 .Or. Empty(SM0->M0_TPINSC),SM0->M0_CGC,"")
    oWS:oWSEMPRESA:cCPF        := IIF(SM0->M0_TPINSC==3,SM0->M0_CGC,"")
    oWS:oWSEMPRESA:cIE         := SM0->M0_INSC
    oWS:oWSEMPRESA:cIM         := SM0->M0_INSCM
    oWS:oWSEMPRESA:cNOME       := SM0->M0_NOMECOM
    oWS:oWSEMPRESA:cFANTASIA   := SM0->M0_NOME
    oWS:oWSEMPRESA:cENDERECO   := FisGetEnd(SM0->M0_ENDENT)[1]
    oWS:oWSEMPRESA:cNUM        := FisGetEnd(SM0->M0_ENDENT)[3]
    oWS:oWSEMPRESA:cCOMPL      := FisGetEnd(SM0->M0_ENDENT)[4]
    oWS:oWSEMPRESA:cUF         := SM0->M0_ESTENT
    oWS:oWSEMPRESA:cCEP        := SM0->M0_CEPENT
    oWS:oWSEMPRESA:cCOD_MUN    := SM0->M0_CODMUN
    oWS:oWSEMPRESA:cCOD_PAIS   := "1058"
    oWS:oWSEMPRESA:cBAIRRO     := SM0->M0_BAIRENT
    oWS:oWSEMPRESA:cMUN        := SM0->M0_CIDENT
    oWS:oWSEMPRESA:cCEP_CP     := Nil
    oWS:oWSEMPRESA:cCP         := Nil
    oWS:oWSEMPRESA:cDDD        := Str(FisGetTel(SM0->M0_TEL)[2],3)
    oWS:oWSEMPRESA:cFONE       := AllTrim(Str(FisGetTel(SM0->M0_TEL)[3],15))
    oWS:oWSEMPRESA:cFAX        := AllTrim(Str(FisGetTel(SM0->M0_FAX)[3],15))
    oWS:oWSEMPRESA:cEMAIL      := UsrRetMail(RetCodUsr())
    oWS:oWSEMPRESA:cNIRE       := SM0->M0_NIRE
    oWS:oWSEMPRESA:dDTRE       := SM0->M0_DTRE
    oWS:oWSEMPRESA:cNIT        := IIF(SM0->M0_TPINSC==1,SM0->M0_CGC,"")
    oWS:oWSEMPRESA:cINDSITESP  := ""
    oWS:oWSEMPRESA:cID_MATRIZ  := ""
    oWS:oWSOUTRASINSCRICOES:oWSInscricao := SPEDADM_ARRAYOFSPED_GENERICSTRUCT():New()
    oWS:_URL := AllTrim(cURL)+"/SPEDADM.apw"
    If oWs:ADMEMPRESAS()
        cIdEnt  := oWs:cADMEMPRESASRESULT
    Else
        Aviso("SPED",IIf(Empty(GetWscError(3)),GetWscError(1),GetWscError(3)),{"Ok"},3)
    EndIf

    RestArea(aArea)
Return(cIdEnt)

User Function COMXCHV(cChaveNFe,lLote,lJob,lWeb)//ConsNFeChave(cChaveNFe,lLote,lJob,lWeb)

    Local cURL     := PadR(GetNewPar("MV_SPEDURL","http://"),250)
    Local cMensagem:= ""
    Local oWS
    Local lErro := .F.

    If SDS->(Eof()) .And. SDS->(Bof())
        Aviso("Atenção","Sem Itens para executar esta opção. ",{"Voltar"})
        Return
    EndIf

    If ValType(cChaveNFe)== 'U'
        cChaveNFe:= SDS->DS_CHAVENF
    EndIf

    If ValType(lLote) == 'U'
        lLote := .F.
    EndIf

    If ValType(lJob) == 'U'
        lJob := .F.
    EndIf

    If ValType(lWeb) == 'U'
        lWeb := .F.
    EndIf
    If ValType(cIdEnt) == 'U'
        cIdEnt := U_COMXGETID()
    EndIf
    oWs:= WsNFeSBra():New()
    oWs:cUserToken   := "TOTVS"
    oWs:cID_ENT    	 := cIdEnt
    ows:cCHVNFE		 := cChaveNFe
    oWs:_URL         := AllTrim(cURL)+"/NFeSBRA.apw"

    If oWs:ConsultaChaveNFE()
        cMensagem := ""
        If !Empty(oWs:oWSCONSULTACHAVENFERESULT:cVERSAO)
            cMensagem += "Versão da Mensagem"+": "+oWs:oWSCONSULTACHAVENFERESULT:cVERSAO+CRLF
        EndIf
        cMensagem += "Ambiente"+": "+IIf(oWs:oWSCONSULTACHAVENFERESULT:nAMBIENTE==1,"Produção","Homologação")+CRLF //"Produção"###"Homologação"
        cMensagem += "Cod.Ret.NFe"+": "+oWs:oWSCONSULTACHAVENFERESULT:cCODRETNFE+CRLF
        cMensagem += "Msg.Ret.NFe"+": "+oWs:oWSCONSULTACHAVENFERESULT:cMSGRETNFE+CRLF
        If !Empty(oWs:oWSCONSULTACHAVENFERESULT:cPROTOCOLO)
            cMensagem += "Protocolo"+": "+oWs:oWSCONSULTACHAVENFERESULT:cPROTOCOLO+CRLF
        EndIf
        //QUANDO NAO ESTIVER OK NAO IMPORTA, CODIGO DIFERENTE DE 100
        If oWs:oWSCONSULTACHAVENFERESULT:cCODRETNFE # "100"
            lErro := .T.
        EndIf

        If !lWeb .and. !lLote
            Aviso("Consulta NF",cMensagem,{"Ok"},3)
        Else
            If lLote
                Return({lErro,cMensagem})
            EndIf
        EndIf
    Else
        If !lWeb
            Aviso("SPED",IIf(Empty(GetWscError(3)),GetWscError(1),GetWscError(3)),{"Ok"},3)
        Else
            Return({lErro,IIf(Empty(GetWscError(3)),GetWscError(1),GetWscError(3))})
        EndIf
    EndIf

Return(lErro)


User Function COMXEMIT(_cAlias)//VisuForn(_cAlias)

    Local aArea

    _cFilSAX	:= xFilial(_cAlias)
//_cFilSA2	:= xFilial("SA2")

    If SDS->(Eof()) .And. SDS->(Bof())
        Aviso("Atenção","Sem Itens para executar esta opção. ",{"Voltar"})
        Return
    EndIf

    If _cAlias == "SA2"
        aArea := SA2->(GetArea())
        DbSelectArea("SA2")
        DbSetOrder(1)
        DbSeek(_cFilSAX + SDS->(DS_FORNEC+DS_LOJA))
        AxVisual("SA2",Recno(),2)
        RestArea(aArea)

    ElseIf _cAlias == "SA1"
        aArea := SA1->(GetArea())
        DbSelectArea("SA1")
        DbSetOrder(1)
        DbSeek(_cFilSAX + SDS->(DS_FORNEC+DS_LOJA))
        AxVisual("SA1",Recno(),2)
        RestArea(aArea)

    EndIf

Return nil


User Function SDSATUL()

    DbSelectArea("SDS")


Return

User Function COMXDMO(nMaxReg)
    Local lRet   := .F.
    Local cQuery :=""
    Local nReg   := 0
    Default nMaxReg := 50

    cQuery := "SELECT COUNT(*) nReg FROM " + RetSqlName("SDS") + " SDS "
    cQuery += " WHERE SDS.D_E_L_E_T_ = '' AND DS_FILIAL ='"+xFilial("SDS")+"' "
    cQuery := ChangeQuery(cQuery)

    If Select("TRB") > 0
        TRB->(dbCloseArea())
    EndIf

    TcQuery cQuery new Alias "TRB"
    nReg := TRB->NREG

    If Select("TRB") > 0
        TRB->(dbCloseArea())
    EndIf

    If nReg >= nMaxReg
        lRet := .t.
    EndIF

Return(lRet)
