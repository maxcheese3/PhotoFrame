# Builds build\framekiosk.apk without Gradle or Android Studio.
# Needs: JDK 17 and Android build-tools 34 + platform 34.
# This repo has them in ..\tools (see README), or set ANDROID_HOME / JAVA_HOME.
#   .\build.ps1
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$root = Split-Path -Parent $PSScriptRoot
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $root 'tools\android-sdk' }
$bt = Join-Path $sdk 'build-tools\34.0.0'
$jar = Join-Path $sdk 'platforms\android-34\android.jar'

$jdk = $env:JAVA_HOME
if (-not $jdk) {
  $candidate = Get-ChildItem (Join-Path $root 'tools') -Directory -Filter 'jdk-*' -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($candidate) { $jdk = $candidate.FullName }
}
if (-not $jdk -or -not (Test-Path (Join-Path $jdk 'bin\javac.exe'))) { throw 'JDK 17 not found. Set JAVA_HOME.' }
$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$bt;$env:PATH"

$ks = "$env:USERPROFILE\.android\debug.keystore"
if (-not (Test-Path $jar)) { throw "android.jar not found at $jar" }

if (Test-Path build) { Remove-Item build -Recurse -Force }
New-Item -ItemType Directory build\gen, build\classes | Out-Null

function Run($exe, [string[]]$a) {
  & $exe @a
  if ($LASTEXITCODE -ne 0) { throw "$exe failed ($LASTEXITCODE)" }
}

Run "$bt\aapt2.exe" @('link', '-o', 'build\base.apk', '-I', $jar, '--manifest', 'AndroidManifest.xml',
  '--java', 'build\gen', '--min-sdk-version', '23', '--target-sdk-version', '28', '--version-code', '6', '--version-name', '1.5')

$src = @(Get-ChildItem src -Recurse -Filter *.java | ForEach-Object FullName)
$rjava = 'build\gen\win\maxcheese3\framekiosk\R.java'
if (Test-Path $rjava) { $src += $rjava }
Run 'javac' (@('-nowarn', '-source', '8', '-target', '8', '-classpath', $jar, '-d', 'build\classes') + $src)

$classes = Get-ChildItem build\classes -Recurse -Filter *.class | ForEach-Object FullName
Run "$bt\d8.bat" (@('--min-api', '23', '--lib', $jar, '--output', 'build') + $classes)

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::Open((Resolve-Path build\base.apk), 'Update')
[IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Resolve-Path build\classes.dex), 'classes.dex') | Out-Null
$zip.Dispose()

Run "$bt\zipalign.exe" @('-f', '4', 'build\base.apk', 'build\aligned.apk')

if (-not (Test-Path $ks)) {
  New-Item -ItemType Directory -Force (Split-Path $ks) | Out-Null
  Run 'keytool' @('-genkeypair', '-keystore', $ks, '-storepass', 'android', '-keypass', 'android', '-alias', 'androiddebugkey',
    '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=Android Debug,O=Android,C=US')
}
Run "$bt\apksigner.bat" @('sign', '--ks', $ks, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--out', 'build\framekiosk.apk', 'build\aligned.apk')
Write-Output 'Built frame-app\build\framekiosk.apk'
