$envPath = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env"
$dbLine = (Get-Content $envPath | Where-Object { $_ -match "^DATABASE_URL=" })
$url = ($dbLine -split "=", 2)[1].Trim('"')
if ($url -match "^(postgres://[^:]+:)([^@]+)(@.*)$") {
  "DATABASE_URL host/port parse: " + (($url -replace "//[^:]+:[^@]+@", "//***:***@"))
} else {
  "DATABASE_URL: " + ($url -replace "//[^:]+:[^@]+@", "//***:***@")
}
# also show password length only
if ($url -match "//([^:]+):([^@]+)@([^/]+)/(.+)") {
  "user=" + $matches[1]
  "pwLen=" + $matches[2].Length
  "host=" + $matches[3]
  "db=" + $matches[4]
}
