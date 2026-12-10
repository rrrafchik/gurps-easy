# common.ps1
# Общие помощники для запуска SQL-тестов. Не выполняет SQL при загрузке.

$script:ProtectedDatabases = @('postgres', 'template0', 'template1', 'gurps_easy_dev')

function Assert-SafeTestDatabase {
  param([string]$Name)

  if ([string]::IsNullOrWhiteSpace($Name)) {
    throw 'Database name is empty. Refusing to drop anything.'
  }
  if ($Name.Length -gt 63) {
    throw "Database name is longer than 63 characters: '$Name'."
  }
  if ($script:ProtectedDatabases -contains $Name.ToLowerInvariant()) {
    throw "Database '$Name' is protected and cannot be recreated by tests."
  }
  if ($Name -notmatch '^gurps_easy_test(_[a-z0-9]+)*$') {
    throw "Database '$Name' is not a dedicated test database. Expected gurps_easy_test or gurps_easy_test_<suffix>."
  }
  return $Name
}

function Quote-Identifier {
  param([string]$Name)
  return '"' + $Name.Replace('"', '""') + '"'
}
