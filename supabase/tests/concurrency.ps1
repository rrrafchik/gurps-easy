param(
  [string]$PsqlPath = "$env:LOCALAPPDATA\gurps-easy-dev\pgsql\bin\psql.exe",
  [string]$PgHost = '127.0.0.1',
  [int]$Port = 55432,
  [string]$PgUser = 'postgres',
  [string]$Database = 'gurps_easy_test_conc'
)

# Конкурентные проверки аудита GE-004 (R1): приглашения и участники
# выполняются несколькими реальными соединениями PostgreSQL.

$ErrorActionPreference = 'Stop'
$env:PGCLIENTENCODING = 'UTF8'

. (Join-Path $PSScriptRoot 'common.ps1')

$Database = Assert-SafeTestDatabase -Name $Database
$quotedDatabase = Quote-Identifier -Name $Database

if (-not (Test-Path $PsqlPath)) {
  throw "psql not found: $PsqlPath"
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$migrationsDir = Join-Path $repoRoot 'supabase\migrations'
$testsDir = $PSScriptRoot

$OwnerId = '11111111-1111-1111-1111-111111111111'
$PlayerId = '22222222-2222-2222-2222-222222222222'
$Guest1Id = '44444444-4444-4444-4444-444444444444'
$Guest2Id = '55555555-5555-5555-5555-555555555555'
$Gm1Id = '66666666-6666-6666-6666-666666666666'
$Gm2Id = '77777777-7777-7777-7777-777777777777'
$Guest3Id = '88888888-8888-8888-8888-888888888888'

$Claims = @{
  owner  = '{"sub":"11111111-1111-1111-1111-111111111111"}'
  player = '{"sub":"22222222-2222-2222-2222-222222222222"}'
  guest1 = '{"sub":"44444444-4444-4444-4444-444444444444"}'
  guest2 = '{"sub":"55555555-5555-5555-5555-555555555555"}'
  gm1    = '{"sub":"66666666-6666-6666-6666-666666666666"}'
  gm2    = '{"sub":"77777777-7777-7777-7777-777777777777"}'
  guest3 = '{"sub":"88888888-8888-8888-8888-888888888888"}'
}

$script:Failures = 0
$script:Sessions = @()
$script:TempDirs = @()

function Fail-Test {
  param([string]$Message)
  $script:Failures++
  Write-Host "FAIL: $Message"
}

function Assert-Equal {
  param($Actual, $Expected, [string]$Message)
  if ("$Actual" -ne "$Expected") {
    Fail-Test "$Message (ожидалось '$Expected', получено '$Actual')"
  }
  else {
    Write-Host "ok: $Message"
  }
}

function Invoke-PsqlRaw {
  param([string[]]$Arguments)

  $previous = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $output = & $PsqlPath @Arguments 2>&1
    $code = $LASTEXITCODE
  }
  finally {
    $ErrorActionPreference = $previous
  }
  return [pscustomobject]@{ Code = $code; Text = ($output -join "`n") }
}

function Invoke-Sql {
  param([string]$Sql, [switch]$AllowError)

  $path = [System.IO.Path]::GetTempFileName()
  try {
    [System.IO.File]::WriteAllText($path, "`\set VERBOSITY verbose`n" + $Sql, (New-Object System.Text.UTF8Encoding($false)))
    $result = Invoke-PsqlRaw -Arguments @('-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-d', $Database, '-tA', '-q', '-v', 'ON_ERROR_STOP=1', '-f', $path)
  }
  finally {
    Remove-Item -Path $path -Force -ErrorAction SilentlyContinue
  }

  if ($result.Code -ne 0 -and -not $AllowError) {
    throw "SQL failed: $Sql`n$($result.Text)"
  }
  return $result
}

function Invoke-SqlValue {
  param([string]$Sql)

  $result = Invoke-Sql -Sql $Sql
  $lines = @($result.Text -split "`r?`n" | Where-Object { $_ -match '\S' })
  if ($lines.Count -eq 0) { throw "No value returned: $Sql" }
  return $lines[-1].Trim()
}

function New-Campaign {
  param([string]$Title)
  return Invoke-SqlValue "select set_config('request.jwt.claims','$($Claims.owner)',false); select id from public.create_campaign('$Title')"
}

function New-Invitation {
  param([string]$CampaignId, [int]$MaxUses = 1, [string]$Role = 'player')
  return Invoke-SqlValue "select set_config('request.jwt.claims','$($Claims.owner)',false); select code from public.create_campaign_invitation('$CampaignId','$Role',interval '1 hour',$MaxUses)"
}

function Add-Member {
  param([string]$CampaignId, [string]$UserId, [string]$Role)
  $null = Invoke-Sql "insert into public.campaign_members (campaign_id, user_id, role) values ('$CampaignId','$UserId','$Role')"
}

function Start-Session {
  param(
    [string]$Name,
    [string]$ClaimsJson,
    [string]$Body,
    [double]$SleepAfter = 1.0,
    [int]$DelayMs = 0
  )

  $dir = Join-Path ([System.IO.Path]::GetTempPath()) ('ge004-r1-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $dir | Out-Null
  $script:TempDirs += $dir

  $sqlPath = Join-Path $dir 'session.sql'
  $outPath = Join-Path $dir 'stdout.txt'
  $errPath = Join-Path $dir 'stderr.txt'

  $lines = @(
    '\set ON_ERROR_STOP on',
    '\set VERBOSITY verbose',
    'begin;',
    "select set_config('request.jwt.claims','$ClaimsJson',true);",
    $Body,
    "select pg_sleep($SleepAfter);",
    'commit;'
  )
  [System.IO.File]::WriteAllLines($sqlPath, $lines, (New-Object System.Text.UTF8Encoding($false)))

  if ($DelayMs -gt 0) { Start-Sleep -Milliseconds $DelayMs }

  $process = Start-Process -FilePath $PsqlPath `
    -ArgumentList @('-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-d', $Database, '-f', $sqlPath) `
    -PassThru -NoNewWindow -RedirectStandardOutput $outPath -RedirectStandardError $errPath

  $script:Sessions += [pscustomobject]@{
    Name  = $Name
    Process = $process
    Stdout  = $outPath
    Stderr  = $errPath
  }
}

function Wait-Sessions {
  foreach ($session in $script:Sessions) {
    if (-not $session.Process.WaitForExit(60000)) {
      $session.Process.Kill()
      Fail-Test "сессия $($session.Name) не завершилась за 60 секунд"
    }
    $session.Process.WaitForExit()
    $session.Process.Refresh()
  }
}

function Get-Session {
  param([string]$Name)
  return $script:Sessions | Where-Object { $_.Name -eq $Name }
}

function Get-SessionFailed {
  param([string]$Name)
  $errorText = Get-SessionError -Name $Name
  return [bool]($errorText -match 'ERROR')
}

function Get-SessionError {
  param([string]$Name)
  $session = Get-Session -Name $Name
  return (Get-Content -Path $session.Stderr -Raw -ErrorAction SilentlyContinue)
}

function Reset-Sessions {
  $script:Sessions = @()
}

function Complete-Scenario {
  param([string]$Title)
  Wait-Sessions
  Write-Host "== $Title =="
}

# Подготовка базы

Write-Host "== Prepare concurrency database: $Database =="
Write-Host "WARNING: database $Database will be dropped and recreated."
$prep = Invoke-PsqlRaw -Arguments @(
  '-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-d', 'postgres', '-v', 'ON_ERROR_STOP=1',
  '-c', "drop database if exists $quotedDatabase;",
  '-c', "create database $quotedDatabase encoding 'UTF8' template template0;"
)
if ($prep.Code -ne 0) { throw "Failed to recreate database: $($prep.Text)" }

$bootstrap = Invoke-PsqlRaw -Arguments @('-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-d', $Database, '-q', '-v', 'ON_ERROR_STOP=1', '-f', (Join-Path $testsDir 'bootstrap.sql'))
if ($bootstrap.Code -ne 0) { throw "bootstrap.sql failed: $($bootstrap.Text)" }

Get-ChildItem -Path $migrationsDir -Filter '*.sql' | Sort-Object Name | ForEach-Object {
  Write-Host "   migration $($_.Name)"
  $migration = Invoke-PsqlRaw -Arguments @('-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-d', $Database, '-q', '-v', 'ON_ERROR_STOP=1', '-f', $_.FullName)
  if ($migration.Code -ne 0) { throw "Migration failed: $($_.Name): $($migration.Text)" }
}

$null = Invoke-Sql 'GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public, app TO service_role;'

$userRows = @(
  "('$OwnerId','owner@example.test','{}')",
  "('$PlayerId','player@example.test','{}')",
  "('$Guest1Id','guest1@example.test','{}')",
  "('$Guest2Id','guest2@example.test','{}')",
  "('$Gm1Id','gm1@example.test','{}')",
  "('$Gm2Id','gm2@example.test','{}')",
  "('$Guest3Id','guest3@example.test','{}')"
) -join ','
$null = Invoke-Sql "insert into auth.users (id, email, raw_user_meta_data) values $userRows"

function Get-UsedCount([string]$InvitationId) {
  return [int](Invoke-SqlValue "select used_count from public.campaign_invitations where id = '$InvitationId'")
}

function Get-ActiveMemberCount([string]$CampaignId, [string]$UserId) {
  return [int](Invoke-SqlValue "select count(*) from public.campaign_members where campaign_id = '$CampaignId' and user_id = '$UserId' and removed_at is null")
}

# 1. max_uses = 1, два разных пользователя

$cid = New-Campaign 'Concurrent one use'
# Код возвращается только функцией, поэтому запоминаем пару id|code.
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$inv = $pairValue.Split('|')[0]
$code = $pairValue.Split('|')[1]

Reset-Sessions
Start-Session -Name 's1-a' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 's1-b' -ClaimsJson $Claims.guest2 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'max_uses = 1, два пользователя'
Assert-Equal (Get-SessionFailed 's1-a') $false 'первый пользователь погасил приглашение'
Assert-Equal (Get-SessionFailed 's1-b') $true 'второй пользователь получил ошибку'
Assert-Equal ((Get-SessionError 's1-b') -match 'P0001') $true 'второй пользователь получил P0001'
Assert-Equal (Get-UsedCount $inv) 1 'used_count не превышает max_uses'
Assert-Equal (Get-ActiveMemberCount $cid $Guest1Id) 1 'первый пользователь стал участником'
Assert-Equal (Get-ActiveMemberCount $cid $Guest2Id) 0 'второй пользователь не стал участником'

# 2. max_uses = 2, три пользователя

$cid = New-Campaign 'Concurrent two uses'
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',2)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$inv = $pairValue.Split('|')[0]
$code = $pairValue.Split('|')[1]

Reset-Sessions
Start-Session -Name 's2-a' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 1.5 -DelayMs 0
Start-Session -Name 's2-b' -ClaimsJson $Claims.guest2 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 1.0 -DelayMs 350
Start-Session -Name 's2-c' -ClaimsJson $Claims.guest3 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 0.3 -DelayMs 700
Complete-Scenario 'max_uses = 2, три пользователя'
Assert-Equal (Get-SessionFailed 's2-a') $false 'первый пользователь погасил приглашение (max_uses = 2)'
Assert-Equal (Get-SessionFailed 's2-b') $false 'второй пользователь погасил приглашение (max_uses = 2)'
Assert-Equal (Get-SessionFailed 's2-c') $true 'третий пользователь получил ошибку (max_uses = 2)'
Assert-Equal (Get-UsedCount $inv) 2 'used_count равен max_uses'
Assert-Equal (Get-ActiveMemberCount $cid $Guest1Id) 1 'первый участник добавлен'
Assert-Equal (Get-ActiveMemberCount $cid $Guest2Id) 1 'второй участник добавлен'
Assert-Equal (Get-ActiveMemberCount $cid $Guest3Id) 0 'третий участник не добавлен'

# 3. Погашение и отзыв одновременно (отзыв первым)

$cid = New-Campaign 'Concurrent revoke'
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$inv = $pairValue.Split('|')[0]
$code = $pairValue.Split('|')[1]

Reset-Sessions
Start-Session -Name 's3-a' -ClaimsJson $Claims.owner -Body "select public.revoke_campaign_invitation('$inv');" -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 's3-b' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'погашение и отзыв одновременно'
Assert-Equal (Get-SessionFailed 's3-a') $false 'отзыв выполнен'
Assert-Equal (Get-SessionFailed 's3-b') $true 'погашение после отзыва отклонено'
Assert-Equal ((Get-SessionError 's3-b') -match 'P0001') $true 'погашение получило P0001'
Assert-Equal (Get-UsedCount $inv) 0 'счётчик не увеличен'
Assert-Equal (Get-ActiveMemberCount $cid $Guest1Id) 0 'участник не добавлен'

# 4. Погашение и архивирование одновременно (архив первым)

$cid = New-Campaign 'Concurrent archive'
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$inv = $pairValue.Split('|')[0]
$code = $pairValue.Split('|')[1]

Reset-Sessions
Start-Session -Name 's4-a' -ClaimsJson $Claims.owner -Body "select public.archive_campaign('$cid');" -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 's4-b' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'погашение и архивирование одновременно'
Assert-Equal (Get-SessionFailed 's4-a') $false 'архивирование выполнено'
Assert-Equal (Get-SessionFailed 's4-b') $true 'погашение в архивной кампании отклонено'
Assert-Equal ((Get-SessionError 's4-b') -match 'P0002') $true 'погашение получило P0002'
Assert-Equal (Get-UsedCount $inv) 0 'счётчик не увеличен при архиве'
Assert-Equal (Get-ActiveMemberCount $cid $Guest1Id) 0 'участник не добавлен в архивную кампанию'

# 5. Повторное погашение тем же пользователем

$cid = New-Campaign 'Concurrent same user'
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$inv = $pairValue.Split('|')[0]
$code = $pairValue.Split('|')[1]

Reset-Sessions
Start-Session -Name 's5-a' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 1.0 -DelayMs 0
Start-Session -Name 's5-b' -ClaimsJson $Claims.guest1 -Body "select public.redeem_campaign_invitation('$code');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'повторное погашение тем же пользователем'
$successes = @(@('s5-a', 's5-b') | Where-Object { -not (Get-SessionFailed $_) })
Assert-Equal $successes.Count 1 'успешно только одно погашение'
Assert-Equal (Get-UsedCount $inv) 1 'код израсходован один раз'
Assert-Equal (Get-ActiveMemberCount $cid $Guest1Id) 1 'участник добавлен один раз'

# 6. Повышение игрока и удаление мастером (повышение первым)

$cid = New-Campaign 'Concurrent promote then remove'
Add-Member -CampaignId $cid -UserId $Gm1Id -Role 'gm'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'

Reset-Sessions
Start-Session -Name 's6-a' -ClaimsJson $Claims.owner -Body "select public.change_member_role('$cid','$PlayerId','gm');" -SleepAfter 1.0 -DelayMs 0
Start-Session -Name 's6-b' -ClaimsJson $Claims.gm1 -Body "select public.remove_campaign_member('$cid','$PlayerId');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'повышение игрока и удаление мастером (повышение первым)'
Assert-Equal (Get-SessionFailed 's6-a') $false 'повышение выполнено'
Assert-Equal (Get-SessionFailed 's6-b') $true 'удаление после повышения отклонено'
Assert-Equal ((Get-SessionError 's6-b') -match '42501') $true 'удаление получило 42501'
Assert-Equal (Invoke-SqlValue "select role from public.campaign_members where campaign_id='$cid' and user_id='$PlayerId'") 'gm' 'роль после операций — gm'
Assert-Equal (Get-ActiveMemberCount $cid $PlayerId) 1 'участник остался активным'

# 7. Удаление и повышение (удаление первым)

$cid = New-Campaign 'Concurrent remove then promote'
Add-Member -CampaignId $cid -UserId $Gm1Id -Role 'gm'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'

Reset-Sessions
Start-Session -Name 's7-a' -ClaimsJson $Claims.gm1 -Body "select public.remove_campaign_member('$cid','$PlayerId');" -SleepAfter 1.0 -DelayMs 0
Start-Session -Name 's7-b' -ClaimsJson $Claims.owner -Body "select public.change_member_role('$cid','$PlayerId','gm');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'удаление и повышение (удаление первым)'
Assert-Equal (Get-SessionFailed 's7-a') $false 'удаление выполнено'
Assert-Equal (Get-SessionFailed 's7-b') $true 'повышение удалённого отклонено'
Assert-Equal ((Get-SessionError 's7-b') -match 'P0002') $true 'повышение получило P0002'
Assert-Equal (Get-ActiveMemberCount $cid $PlayerId) 0 'участник удалён'
Assert-Equal (Invoke-SqlValue "select role from public.campaign_members where campaign_id='$cid' and user_id='$PlayerId'") 'player' 'роль удалённого не изменена'

# 8. Встречная передача владения

$cid = New-Campaign 'Concurrent transfer'
Add-Member -CampaignId $cid -UserId $Gm1Id -Role 'gm'
Add-Member -CampaignId $cid -UserId $Gm2Id -Role 'gm'

Reset-Sessions
Start-Session -Name 's8-a' -ClaimsJson $Claims.owner -Body "select public.transfer_campaign_ownership('$cid','$Gm1Id');" -SleepAfter 1.0 -DelayMs 0
Start-Session -Name 's8-b' -ClaimsJson $Claims.owner -Body "select public.transfer_campaign_ownership('$cid','$Gm2Id');" -SleepAfter 0.2 -DelayMs 400
Complete-Scenario 'встречная передача владения'
$ownerId = Invoke-SqlValue "select owner_id from public.campaigns where id='$cid'"
$ownerRows = Invoke-SqlValue "select count(*) from public.campaign_members where campaign_id='$cid' and role='owner' and removed_at is null"
Assert-Equal ($ownerId -in @($Gm1Id, $Gm2Id)) $true 'владельцем стал один из участников'
Assert-Equal $ownerRows 1 'в кампании ровно один владелец'
$transferSuccesses = @(@('s8-a', 's8-b') | Where-Object { -not (Get-SessionFailed $_) })
Assert-Equal $transferSuccesses.Count 1 'успешна только одна передача'

# 9. Просроченный и отозванный код (одно соединение)

$cid = New-Campaign 'Expired and revoked'
$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$expiredInv = $pairValue.Split('|')[0]
$expiredCode = $pairValue.Split('|')[1]
$null = Invoke-Sql "update public.campaign_invitations set created_at = now() - interval '2 days', expires_at = now() - interval '1 day' where id = '$expiredInv'"

$expired = Invoke-Sql -AllowError -Sql "select set_config('request.jwt.claims','$($Claims.guest1)',false); select public.redeem_campaign_invitation('$expiredCode')"
Assert-Equal ($expired.Code -ne 0) $true 'просроченный код отклонён'
Assert-Equal ($expired.Text -match 'P0001') $true 'просроченный код дал P0001'

$pair = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select invitation_id || '|' || code from public.create_campaign_invitation('$cid','player',interval '1 hour',1)"
$pairValue = @($pair.Text -split "`r?`n" | Where-Object { $_ -match '\|' })[-1].Trim()
$revokedInv = $pairValue.Split('|')[0]
$revokedCode = $pairValue.Split('|')[1]
$null = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select public.revoke_campaign_invitation('$revokedInv')"

$revoked = Invoke-Sql -AllowError -Sql "select set_config('request.jwt.claims','$($Claims.owner)',false); select public.redeem_campaign_invitation('$revokedCode')"
Assert-Equal ($revoked.Code -ne 0) $true 'отозванный код отклонён владельцем'
Assert-Equal ($revoked.Text -match 'P0001') $true 'отозванный код дал P0001'

# 10. Две одновременные покупки разных перков при балансе на одну покупку.
# Обе транзакции запускаются отдельными psql-процессами. Первая удерживает
# блокировку строки персонажа после покупки; вторая должна дождаться commit,
# увидеть актуальный баланс и завершиться ошибкой недостатка CP.

$cid = New-Campaign 'Concurrent perk purchases'
Add-Member -CampaignId $cid -UserId $Gm1Id -Role 'gm'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'
$perkA = Invoke-SqlValue @"
select set_config('request.jwt.claims','$($Claims.gm1)',false);
select (public.save_global_library_entry(
 null,'perk','Concurrent perk A','','Тест конкурентной покупки A.','','fixed',2,1,
 '{"modifiable":false}'::jsonb,array['test'],'Basic Set test','101','','',false
)).id;
"@
$perkB = Invoke-SqlValue @"
select set_config('request.jwt.claims','$($Claims.gm1)',false);
select (public.save_global_library_entry(
 null,'perk','Concurrent perk B','','Тест конкурентной покупки B.','','fixed',2,1,
 '{"modifiable":false}'::jsonb,array['test'],'Basic Set test','101','','',false
)).id;
"@

$characterId = Invoke-SqlValue @"
select set_config('request.jwt.claims','$($Claims.player)',false);
insert into public.characters(campaign_id,owner_id,name,concept,data)
values ('$cid','$PlayerId','Concurrent buyer','',
 '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'::jsonb)
returning id;
"@
$null = Invoke-Sql "select set_config('request.jwt.claims','$($Claims.gm1)',false); select public.award_character_points('$characterId',3,'Конкурентный тест покупки перков','cccccccc-cccc-4ccc-8ccc-cccccccccccc')"

Reset-Sessions
Start-Session -Name 'perk-a' -ClaimsJson $Claims.player -Body "select public.purchase_character_global_perk('$characterId','$perkA',2,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');" -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 'perk-b' -ClaimsJson $Claims.player -Body "select public.purchase_character_global_perk('$characterId','$perkB',2,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');" -SleepAfter 0.2 -DelayMs 250
Complete-Scenario 'две одновременные покупки перков, 3 CP на две покупки по 2 CP'
$perkSuccesses = @(@('perk-a','perk-b') | Where-Object { -not (Get-SessionFailed $_) })
Assert-Equal $perkSuccesses.Count 1 'успешна ровно одна из двух покупок'
Assert-Equal ((Get-SessionError 'perk-a') -match 'Недостаточно CP' -or (Get-SessionError 'perk-b') -match 'Недостаточно CP') $true 'проигравшая покупка видит актуальный недостаточный баланс'
Assert-Equal (Invoke-SqlValue "select coalesce(sum(delta),0) from public.character_point_ledger where character_id='$characterId'") 1 'после двух запросов остаток CP равен 1'
Assert-Equal (Invoke-SqlValue "select jsonb_array_length(data->'perks') from public.characters where id='$characterId'") 1 'в листе ровно один купленный перк'

# 11. Идемпотентное создание персонажа: два конкурентных запроса с одним ключом.
# Первая транзакция удерживает уникальную запись до commit; вторая должна
# дождаться её и вернуть тот же character_id без второго INSERT.

$cid = New-Campaign 'Concurrent idempotent character creation'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'
$characterData = '{"schema_version":2,"background":{"concept":"","age":"","appearance":"","languages":""},"attributes":{"st":10,"dx":10,"iq":10,"ht":10},"secondary_adjustments":{},"skills":[],"advantages":[],"disadvantages":[],"quirks":[],"perks":[],"equipment":[],"combat":{"quick_access":{"attributes":[],"skills":[],"weapons":[]}},"notes":""}'
$key = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
$createSql = "select public.create_character_idempotent('$cid','$PlayerId','Concurrent character','Concurrency test','$characterData'::jsonb,'$key');"

Reset-Sessions
Start-Session -Name 'character-create-a' -ClaimsJson $Claims.player -Body $createSql -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 'character-create-b' -ClaimsJson $Claims.player -Body $createSql -SleepAfter 0.2 -DelayMs 250
Complete-Scenario 'два конкурентных создания с одинаковым ключом и payload'
Assert-Equal (Get-SessionFailed 'character-create-a') $false 'первое конкурентное создание успешно'
Assert-Equal (Get-SessionFailed 'character-create-b') $false 'повторное конкурентное создание успешно'
$createdCount = Invoke-SqlValue "select count(*) from public.characters where campaign_id='$cid' and owner_id='$PlayerId' and name='Concurrent character'"
Assert-Equal $createdCount 1 'одинаковый ключ создал ровно одного персонажа'
$operationCount = Invoke-SqlValue "select count(*) from public.character_creation_operations where actor_id='$PlayerId' and idempotency_key='$key'"
Assert-Equal $operationCount 1 'для ключа сохранена ровно одна операция'

# 12. Один ключ с разными payload: ровно один payload должен закрепиться,
# второй запрос обязан получить SQLSTATE 22023, не создавая вторую карточку.

$cid = New-Campaign 'Concurrent idempotency payload mismatch'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'
$key = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
$sqlA = "select public.create_character_idempotent('$cid','$PlayerId','Payload A','Concurrency test','$characterData'::jsonb,'$key');"
$sqlB = "select public.create_character_idempotent('$cid','$PlayerId','Payload B','Concurrency test','$characterData'::jsonb,'$key');"

Reset-Sessions
Start-Session -Name 'character-payload-a' -ClaimsJson $Claims.player -Body $sqlA -SleepAfter 1.2 -DelayMs 0
Start-Session -Name 'character-payload-b' -ClaimsJson $Claims.player -Body $sqlB -SleepAfter 0.2 -DelayMs 250
Complete-Scenario 'один ключ с разными payload'
$payloadSuccesses = @(@('character-payload-a','character-payload-b') | Where-Object { -not (Get-SessionFailed $_) })
Assert-Equal $payloadSuccesses.Count 1 'с разными payload успешен только один запрос'
$payloadErrors = (Get-SessionError 'character-payload-a') + (Get-SessionError 'character-payload-b')
Assert-Equal ($payloadErrors -match '22023') $true 'конфликт payload возвращает SQLSTATE 22023'
$createdCount = Invoke-SqlValue "select count(*) from public.characters where campaign_id='$cid' and owner_id='$PlayerId' and name in ('Payload A','Payload B')"
Assert-Equal $createdCount 1 'конфликт payload не создаёт второго персонажа'

# 13. Первая транзакция откатывается после RPC; ожидающий запрос с тем же
# ключом должен получить возможность создать персонажа после rollback.

$cid = New-Campaign 'Concurrent idempotency rollback'
Add-Member -CampaignId $cid -UserId $PlayerId -Role 'player'
$key = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
$createThenFail = "select public.create_character_idempotent('$cid','$PlayerId','Rollback character','Concurrency test','$characterData'::jsonb,'$key');"
$retrySql = "select public.create_character_idempotent('$cid','$PlayerId','Rollback character','Concurrency test','$characterData'::jsonb,'$key');"

Reset-Sessions
Start-Session -Name 'character-rollback-a' -ClaimsJson $Claims.player -Body "$createThenFail select pg_sleep(1); select 1/0;" -SleepAfter 0.1 -DelayMs 0
Start-Sleep -Milliseconds 250
Start-Session -Name 'character-rollback-b' -ClaimsJson $Claims.player -Body $retrySql -SleepAfter 0.2 -DelayMs 0
Complete-Scenario 'rollback первой транзакции и повтор конкурентного создания'
Assert-Equal (Get-SessionFailed 'character-rollback-a') $true 'первая транзакция завершилась rollback'
Assert-Equal (Get-SessionFailed 'character-rollback-b') $false 'ожидающий запрос создал персонажа после rollback'
$createdCount = Invoke-SqlValue "select count(*) from public.characters where campaign_id='$cid' and owner_id='$PlayerId' and name='Rollback character'"
Assert-Equal $createdCount 1 'после rollback создан ровно один персонаж'

# Итог

foreach ($dir in $script:TempDirs) {
  Remove-Item -Recurse -Force $dir -ErrorAction SilentlyContinue
}

if ($script:Failures -gt 0) {
  Write-Host "Concurrency tests failed: $($script:Failures)"
  exit 1
}

Write-Host 'All concurrency tests passed.'
exit 0
