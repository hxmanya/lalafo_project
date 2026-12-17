$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (Test-Path .stay/pg17/bin/pg_ctl.exe) {
    $dir = (New-Object -ComObject Scripting.FileSystemObject).GetFolder("$PSScriptRoot/.stay").ShortPath
    & ./.stay/pg17/bin/pg_ctl.exe -D "$dir/data17" status | Out-Null
    if ($LASTEXITCODE -ne 0) {
        & ./.stay/pg17/bin/pg_ctl.exe -D "$dir/data17" -l "$dir/pg17.log" -o "-h 127.0.0.1 -p 55432" -w start
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL startup failed' }
    }
    $env:DB_HOST='127.0.0.1'
    $env:DB_PORT='55432'
    $env:DB_NAME='lalafo_short_stay'
    $env:DB_USER='stay_app'
    $env:DB_PASSWORD=(Get-Content .stay/pg-app -Raw).Trim()
    $env:JWT_SECRET=(Get-Content .stay/jwt-local -Raw).Trim()
}
if (Test-Path .env.2gis) {
    $env:DGIS_API_KEY=(Get-Content .env.2gis -Raw).Trim().Split('=',2)[1]
}
$env:SERVER_ADDRESS='127.0.0.1'
mvn -f backend/pom.xml package -q
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
java -jar backend/target/short-stay-0.1.0.jar --spring.profiles.active=localpg
