$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path .env.2gis) {
    $env:DGIS_API_KEY = (Get-Content .env.2gis -Raw).Trim().Split('=',2)[1]
}
mvn -f backend/pom.xml package -q
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
java -jar backend/target/short-stay-0.1.0.jar --spring.profiles.active=demo
