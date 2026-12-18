param(
    [ValidateSet("all", "api", "web", "scripts", "receita")]
    [string]$Target = "all",
    [switch]$BuildOnly,
    [switch]$PreflightOnly,
    [switch]$NoCache,
    [string]$CaCertificatePath = $env:PUBLISH_CA_CERT
)

$ErrorActionPreference = "Stop"
$generatedCertificate = $false

function Assert-DockerSuccess {
    param([string]$Stage)

    if ($LASTEXITCODE -ne 0) {
        throw "Falha em '$Stage' (codigo $LASTEXITCODE)."
    }
}

function Export-InterceptingCa {
    $certificate = Get-ChildItem Cert:\CurrentUser\Root, Cert:\LocalMachine\Root -ErrorAction SilentlyContinue |
        Where-Object {
            $_.Subject -like "*Kaspersky Endpoint Security Personal Certification Authority*" -and
            $_.NotAfter -gt (Get-Date)
        } |
        Sort-Object NotAfter -Descending |
        Select-Object -First 1

    if (-not $certificate) {
        return $null
    }

    $path = Join-Path ([IO.Path]::GetTempPath()) "rcgcba-npm-ca-$PID.pem"
    $base64 = [Convert]::ToBase64String(
        $certificate.RawData,
        [Base64FormattingOptions]::InsertLineBreaks
    )
    $pem = "-----BEGIN CERTIFICATE-----`n$base64`n-----END CERTIFICATE-----`n"
    [IO.File]::WriteAllText($path, $pem, [Text.UTF8Encoding]::new($false))
    return $path
}

function Invoke-RegistryPreflight {
    param([string]$CertificatePath)

    Write-Host "Verificando acesso seguro ao registry npm..." -ForegroundColor Green
    $dockerArgs = @("run", "--rm")
    if ($CertificatePath) {
        $mount = "type=bind,source=$CertificatePath,target=/tmp/npm-ca.pem,readonly"
        $dockerArgs += @(
            "--mount", $mount,
            "-e", "NODE_EXTRA_CA_CERTS=/tmp/npm-ca.pem"
        )
    }
    $dockerArgs += @(
        "node:24-alpine",
        "npm", "ping",
        "--registry=https://registry.npmjs.org",
        "--fetch-timeout=10000",
        "--fetch-retries=0"
    )

    # O DNS da maquina oscila (18/12/2026: timeout no nslookup e o teste
    # passando na tentativa seguinte). Tres tentativas antes de desistir.
    $tentativas = 3
    for ($i = 1; $i -le $tentativas; $i++) {
        & docker @dockerArgs
        if ($LASTEXITCODE -eq 0) { return }
        if ($i -lt $tentativas) {
            Write-Host "Registry npm sem resposta (tentativa $i de $tentativas). Nova tentativa em 5 s..." -ForegroundColor Yellow
            Start-Sleep -Seconds 5
        }
    }
    Assert-DockerSuccess "teste de acesso ao registry npm"
}

# Queda de conexao no envio e comum e nao e defeito da imagem. Repetir e barato:
# as camadas que ja chegaram ao Docker Hub nao sobem de novo.
function Invoke-ImagePush {
    param([string]$Image)

    $tentativas = 4
    for ($i = 1; $i -le $tentativas; $i++) {
        & docker push $Image
        if ($LASTEXITCODE -eq 0) { return }
        if ($i -lt $tentativas) {
            $espera = 10 * $i
            Write-Host "Envio de $Image falhou (tentativa $i de $tentativas); repetindo em $espera s..." -ForegroundColor Yellow
            Start-Sleep -Seconds $espera
        }
    }
    throw "Falha em 'push de $Image' apos $tentativas tentativas."
}

function Invoke-ImageBuild {
    param(
        [string]$Label,
        [string]$Dockerfile,
        [string[]]$Images,
        [string[]]$ExtraBuildArgs = @()
    )

    Write-Host "`nFazendo build de $Label..." -ForegroundColor Green
    $dockerArgs = @(
        "build",
        "--progress=plain",
        "-f", $Dockerfile
    )
    foreach ($img in $Images) { $dockerArgs += @("-t", $img) }
    if ($script:CaCertificatePath) {
        $dockerArgs += @(
            "--secret",
            "id=npm_ca,src=$script:CaCertificatePath"
        )
    }
    if ($NoCache) {
        $dockerArgs += "--no-cache"
    }
    $dockerArgs += $ExtraBuildArgs
    $dockerArgs += "."

    & docker @dockerArgs
    Assert-DockerSuccess "build de $Label"

    if (-not $script:BuildOnly) {
        Write-Host "Enviando $Label para o Docker Hub..." -ForegroundColor Green
        foreach ($img in $Images) {
            Invoke-ImagePush $img
        }
    }
}

try {
    if ($CaCertificatePath) {
        $CaCertificatePath = (Resolve-Path -LiteralPath $CaCertificatePath).Path
    }
    else {
        $CaCertificatePath = Export-InterceptingCa
        $generatedCertificate = [bool]$CaCertificatePath
    }

    Write-Host "=========================================" -ForegroundColor Cyan
    Write-Host " Publicacao de imagens no Docker Hub" -ForegroundColor Cyan
    Write-Host " Organizacao: bjsoftware" -ForegroundColor Yellow
    Write-Host " Alvo: $Target" -ForegroundColor Yellow
    if ($BuildOnly) {
        Write-Host " Modo de teste: build local, sem push" -ForegroundColor Yellow
    }
    if ($CaCertificatePath) {
        Write-Host " CA adicional: habilitada como segredo temporario" -ForegroundColor Yellow
    }
    Write-Host "=========================================" -ForegroundColor Cyan

    Invoke-RegistryPreflight $CaCertificatePath

    if ($PreflightOnly) {
        Write-Host "Preflight concluido; nenhum build foi iniciado." -ForegroundColor Green
        return
    }

    # Tag de versao alem de latest: permite voltar a imagem anterior (rollback).
    $versao = Get-Date -Format "yyyy.MM.dd-HHmm"

    # Historico de versoes: o bloco `versao: "a-publicar"` recebe a tag antes do
    # build (a imagem web sai com as notas carimbadas); o commit so acontece se a
    # publicacao terminar, e em caso de falha o arquivo volta ao texto original.
    # Build local (-BuildOnly) e alvos sem a aplicacao (scripts/receita) nao carimbam.
    $script:notasPath = Join-Path $PSScriptRoot "apps\web\src\lib\historico-versoes.ts"
    $script:notasOriginal = $null
    if (-not $BuildOnly -and $Target -in @("all", "api", "web")) {
        $texto = [IO.File]::ReadAllText($script:notasPath)
        $regexMarcador = [regex]'(?m)^(\s*)versao: "a-publicar",'
        if ($regexMarcador.IsMatch($texto)) {
            $script:notasOriginal = $texto
            $carimbado = $regexMarcador.Replace($texto, "`${1}versao: `"$versao`",", 1)
            [IO.File]::WriteAllText($script:notasPath, $carimbado, [Text.UTF8Encoding]::new($false))
            Write-Host "Historico de versoes: notas pendentes carimbadas como $versao." -ForegroundColor Green
        }
        else {
            Write-Host "Historico de versoes: nenhuma nota pendente para esta publicacao." -ForegroundColor Yellow
        }
    }
    # Transicao do nome: publica no nome novo (plataforma-*) e no antigo (rcgcba-*).
    # A stack ainda aponta para o antigo ate a troca ser validada; ver
    # docs/planos/2026-10-27-imagens-docker-nome-e-privacidade.md.
    function Get-ImageTags([string]$Nome) {
        return @(
            "bjsoftware/plataforma-${Nome}:latest", "bjsoftware/plataforma-${Nome}:${versao}",
            "bjsoftware/rcgcba-${Nome}:latest", "bjsoftware/rcgcba-${Nome}:${versao}"
        )
    }

    if ($Target -in @("all", "api")) {
        Invoke-ImageBuild `
            -Label "API" `
            -Dockerfile "docker/api.Dockerfile" `
            -Images (Get-ImageTags "api")
    }

    if ($Target -in @("all", "web")) {
        Invoke-ImageBuild `
            -Label "Web" `
            -Dockerfile "docker/web.Dockerfile" `
            -Images (Get-ImageTags "web") `
            -ExtraBuildArgs @(
                "--build-arg",
                # Relativo, para a imagem servir a qualquer cliente (ver web.Dockerfile).
                "NEXT_PUBLIC_API_URL=/api/v1",
                "--build-arg",
                # Mesma tag da imagem: a versao na tela aponta a imagem do rollback.
                "NEXT_PUBLIC_APP_VERSION=$versao"
            )
    }

    # Seed e migrations (imagem enxuta); nao entra em "all" porque muda raramente.
    if ($Target -eq "scripts") {
        Invoke-ImageBuild `
            -Label "Scripts" `
            -Dockerfile "docker/api-scripts.Dockerfile" `
            -Images (Get-ImageTags "scripts")
    }

    # Base propria da Receita (minha-receita com os patches da plataforma);
    # nao entra em "all": muda so quando os patches ou a versao original mudam.
    # Imagem nova, publicada so no nome novo (plataforma-*).
    if ($Target -eq "receita") {
        Invoke-ImageBuild `
            -Label "Base da Receita" `
            -Dockerfile "docker/minha-receita/Dockerfile" `
            -Images @(
                "bjsoftware/plataforma-minha-receita:latest",
                "bjsoftware/plataforma-minha-receita:${versao}"
            )
    }

    Write-Host "`n=========================================" -ForegroundColor Cyan
    if ($BuildOnly) {
        Write-Host " Sucesso! Build local concluido; nada foi enviado." -ForegroundColor Green
    }
    else {
        Write-Host " Sucesso! Imagens publicadas (versao $versao)." -ForegroundColor Green
    }
    Write-Host "=========================================" -ForegroundColor Cyan

    if ($script:notasOriginal) {
        $script:notasOriginal = $null
        # Sem diferenca para o HEAD: o arquivo carimbado ja foi commitado (ex.: a mao
        # durante o build). Nada a fazer; nao e falha.
        & git -C $PSScriptRoot diff --quiet HEAD -- "apps/web/src/lib/historico-versoes.ts"
        if ($LASTEXITCODE -eq 0) {
            Write-Host "Historico de versoes: notas $versao ja estavam commitadas." -ForegroundColor Green
            return
        }
        & git -C $PSScriptRoot commit -q -m "Notas da versao $versao" -- "apps/web/src/lib/historico-versoes.ts"
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Aviso: as notas foram carimbadas como $versao, mas o commit falhou; faca o commit de historico-versoes.ts a mao." -ForegroundColor Yellow
        }
    }
}
catch {
    # Publicacao incompleta: as notas voltam a "a-publicar" para a proxima.
    if ($script:notasOriginal) {
        [IO.File]::WriteAllText($script:notasPath, $script:notasOriginal, [Text.UTF8Encoding]::new($false))
    }
    Write-Host "`n$($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
finally {
    if ($generatedCertificate -and $CaCertificatePath -and (Test-Path -LiteralPath $CaCertificatePath)) {
        Remove-Item -LiteralPath $CaCertificatePath -Force
    }
}
