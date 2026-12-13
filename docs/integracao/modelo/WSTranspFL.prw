#INCLUDE "protheus.ch"
#INCLUDE "apwebsrv.ch"

/* ===============================================================================
WSDL Location    https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx?wsdl
Gerado em        03/12/25 15:59:29
Observa��es      C�digo-Fonte gerado por ADVPL WSDL Client 1.120703
                 Altera��es neste arquivo podem causar funcionamento incorreto
                 e ser�o perdidas caso o c�digo-fonte seja gerado novamente.
=============================================================================== */

User Function _YSOVBPK ; Return  // "dummy" function - Internal Use 

/* -------------------------------------------------------------------------------
WSDL Service WSNewSitex_x0020_WebService
------------------------------------------------------------------------------- */

WSCLIENT WSNewSitex_x0020_WebService

	WSMETHOD NEW
	WSMETHOD INIT
	WSMETHOD RESET
	WSMETHOD CLONE
	WSMETHOD trackingByNFe
	WSMETHOD trackingByVariasNFe
	WSMETHOD trackingByRemetente
	WSMETHOD trackingByRemetenteNotas
	WSMETHOD trackingByDoc
	WSMETHOD trackingByCTe
	WSMETHOD trackingByTrackingNumber
	WSMETHOD trackingByDataEmissaoCTe

	WSDATA   _URL                      AS String
	WSDATA   _CERT                     AS String
	WSDATA   _PRIVKEY                  AS String
	WSDATA   _PASSPHRASE               AS String
	WSDATA   _HEADOUT                  AS Array of String
	WSDATA   _COOKIES                  AS Array of String
	WSDATA   ccnpj                     AS string
	WSDATA   cpassword                 AS string
	WSDATA   cchaveNFe                 AS string
	WSDATA   oWStrackingByNFeResult    AS SCHEMA
	WSDATA   oWStrackingByVariasNFeResult AS SCHEMA
	WSDATA   nnrNF                     AS int
	WSDATA   cserieNF                  AS string
	WSDATA   cremetente                AS string
	WSDATA   oWStrackingByRemetenteResult AS SCHEMA
	WSDATA   cnf                       AS string
	WSDATA   oWStrackingByRemetenteNotasResult AS SCHEMA
	WSDATA   nidConhecimentos          AS long
	WSDATA   oWStrackingByDocResult    AS SCHEMA
	WSDATA   cchaveCTe                 AS string
	WSDATA   oWStrackingByCTeResult    AS SCHEMA
	WSDATA   ctrackingNumber           AS string
	WSDATA   oWStrackingByTrackingNumberResult AS SCHEMA
	WSDATA   cdataEmissaoCTe           AS dateTime
	WSDATA   oWStrackingByDataEmissaoCTeResult AS SCHEMA

ENDWSCLIENT

WSMETHOD NEW WSCLIENT WSNewSitex_x0020_WebService
::Init()
If !FindFunction("XMLCHILDEX")
	UserException("O C�digo-Fonte Client atual requer os execut�veis do Protheus Build [7.00.240223P-20251030] ou superior. Atualize o Protheus ou gere o C�digo-Fonte novamente utilizando o Build atual.")
EndIf
Return Self

WSMETHOD INIT WSCLIENT WSNewSitex_x0020_WebService
	::oWStrackingByNFeResult := NIL 
	::oWStrackingByVariasNFeResult := NIL 
	::oWStrackingByRemetenteResult := NIL 
	::oWStrackingByRemetenteNotasResult := NIL 
	::oWStrackingByDocResult := NIL 
	::oWStrackingByCTeResult := NIL 
	::oWStrackingByTrackingNumberResult := NIL 
	::oWStrackingByDataEmissaoCTeResult := NIL 
Return

WSMETHOD RESET WSCLIENT WSNewSitex_x0020_WebService
	::ccnpj              := NIL 
	::cpassword          := NIL 
	::cchaveNFe          := NIL 
	::oWStrackingByNFeResult := NIL 
	::oWStrackingByVariasNFeResult := NIL 
	::nnrNF              := NIL 
	::cserieNF           := NIL 
	::cremetente         := NIL 
	::oWStrackingByRemetenteResult := NIL 
	::cnf                := NIL 
	::oWStrackingByRemetenteNotasResult := NIL 
	::nidConhecimentos   := NIL 
	::oWStrackingByDocResult := NIL 
	::cchaveCTe          := NIL 
	::oWStrackingByCTeResult := NIL 
	::ctrackingNumber    := NIL 
	::oWStrackingByTrackingNumberResult := NIL 
	::cdataEmissaoCTe    := NIL 
	::oWStrackingByDataEmissaoCTeResult := NIL 
	::Init()
Return

WSMETHOD CLONE WSCLIENT WSNewSitex_x0020_WebService
Local oClone := WSNewSitex_x0020_WebService():New()
	oClone:_URL          := ::_URL 
	oClone:_CERT         := ::_CERT 
	oClone:_PRIVKEY      := ::_PRIVKEY 
	oClone:_PASSPHRASE   := ::_PASSPHRASE 
	oClone:ccnpj         := ::ccnpj
	oClone:cpassword     := ::cpassword
	oClone:cchaveNFe     := ::cchaveNFe
	oClone:nnrNF         := ::nnrNF
	oClone:cserieNF      := ::cserieNF
	oClone:cremetente    := ::cremetente
	oClone:cnf           := ::cnf
	oClone:nidConhecimentos := ::nidConhecimentos
	oClone:cchaveCTe     := ::cchaveCTe
	oClone:ctrackingNumber := ::ctrackingNumber
	oClone:cdataEmissaoCTe := ::cdataEmissaoCTe
Return oClone

// WSDL Method trackingByNFe of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByNFe WSSEND ccnpj,cpassword,cchaveNFe WSRECEIVE oWStrackingByNFeResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByNFe xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("chaveNFe", ::cchaveNFe, cchaveNFe , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByNFe>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByNFe",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByNFeResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYNFERESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByVariasNFe of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByVariasNFe WSSEND ccnpj,cpassword,cchaveNFe WSRECEIVE oWStrackingByVariasNFeResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByVariasNFe xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("chaveNFe", ::cchaveNFe, cchaveNFe , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByVariasNFe>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByVariasNFe",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByVariasNFeResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYVARIASNFERESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByRemetente of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByRemetente WSSEND ccnpj,cpassword,nnrNF,cserieNF,cremetente WSRECEIVE oWStrackingByRemetenteResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByRemetente xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("nrNF", ::nnrNF, nnrNF , "int", .T. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("serieNF", ::cserieNF, cserieNF , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("remetente", ::cremetente, cremetente , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByRemetente>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByRemetente",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByRemetenteResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYREMETENTERESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByRemetenteNotas of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByRemetenteNotas WSSEND ccnpj,cpassword,cnf,cremetente WSRECEIVE oWStrackingByRemetenteNotasResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByRemetenteNotas xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("nf", ::cnf, cnf , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("remetente", ::cremetente, cremetente , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByRemetenteNotas>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByRemetenteNotas",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByRemetenteNotasResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYREMETENTENOTASRESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByDoc of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByDoc WSSEND ccnpj,cpassword,nidConhecimentos WSRECEIVE oWStrackingByDocResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByDoc xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("idConhecimentos", ::nidConhecimentos, nidConhecimentos , "long", .T. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByDoc>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByDoc",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByDocResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYDOCRESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByCTe of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByCTe WSSEND ccnpj,cpassword,cchaveCTe WSRECEIVE oWStrackingByCTeResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByCTe xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("chaveCTe", ::cchaveCTe, cchaveCTe , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByCTe>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByCTe",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByCTeResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYCTERESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByTrackingNumber of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByTrackingNumber WSSEND ctrackingNumber WSRECEIVE oWStrackingByTrackingNumberResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByTrackingNumber xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("trackingNumber", ::ctrackingNumber, ctrackingNumber , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByTrackingNumber>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByTrackingNumber",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByTrackingNumberResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYTRACKINGNUMBERRESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.

// WSDL Method trackingByDataEmissaoCTe of Service WSNewSitex_x0020_WebService

WSMETHOD trackingByDataEmissaoCTe WSSEND ccnpj,cpassword,cdataEmissaoCTe WSRECEIVE oWStrackingByDataEmissaoCTeResult WSCLIENT WSNewSitex_x0020_WebService
Local cSoap := "" , oXmlRet

BEGIN WSMETHOD

cSoap += '<trackingByDataEmissaoCTe xmlns="http://expressojundiai.com.br/NewSitexWebService/Tracking">'
cSoap += WSSoapValue("cnpj", ::ccnpj, ccnpj , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("password", ::cpassword, cpassword , "string", .F. , .F., 0 , NIL, .F.,.F.) 
cSoap += WSSoapValue("dataEmissaoCTe", ::cdataEmissaoCTe, cdataEmissaoCTe , "dateTime", .T. , .F., 0 , NIL, .F.,.F.) 
cSoap += "</trackingByDataEmissaoCTe>"

oXmlRet := SvcSoapCall(Self,cSoap,; 
	"http://expressojundiai.com.br/NewSitexWebService/Tracking/trackingByDataEmissaoCTe",; 
	"DOCUMENT","http://expressojundiai.com.br/NewSitexWebService/Tracking",,,; 
	"https://newsitex.expressojundiai.com.br/NewSitexWebService/Tracking.asmx")

::Init()
::oWStrackingByDataEmissaoCTeResult :=  WSAdvValue( oXmlRet,"_TRACKINGBYDATAEMISSAOCTERESPONSE","SCHEMA",NIL,NIL,NIL,"O",NIL,NIL) 

END WSMETHOD

oXmlRet := NIL
Return .T.
