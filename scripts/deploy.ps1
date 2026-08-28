# Private PDF Studio - Deployment Script (PowerShell)
# This script builds and prepares the project for deployment on Windows

$ErrorActionPreference = "Stop"

Write-Host "🚀 Private PDF Studio Deployment Script" -ForegroundColor Green
Write-Host "======================================"

# Functions
function Log-Step {
    param([string]$Message)
    Write-Host "✓ $Message" -ForegroundColor Green
}

function Log-Error {
    param([string]$Message)
    Write-Host "✗ $Message" -ForegroundColor Red
}

function Log-Info {
    param([string]$Message)
    Write-Host "ℹ $Message" -ForegroundColor Yellow
}

# Check prerequisites
Log-Info "Checking prerequisites..."

try {
    $nodeVersion = node --version
    Log-Step "Node.js $nodeVersion found"
} catch {
    Log-Error "Node.js is not installed"
    exit 1
}

try {
    $npmVersion = npm --version
    Log-Step "npm $npmVersion found"
} catch {
    Log-Error "npm is not installed"
    exit 1
}

# Install dependencies
Log-Step "Installing dependencies..."
npm ci

# Copy PDF.js assets
Log-Step "Copying PDF.js assets..."
node scripts/copy-pdf-worker.mjs

# Run tests
Log-Info "Running tests..."
npm run test:coverage

# Run linting
Log-Step "Running linter..."
npm run lint

# Type checking
Log-Step "Running type check..."
npm run typecheck

# Build web version
Log-Step "Building web version..."
npm run export:static

# Create Windows distribution
Log-Step "Creating Windows distribution..."
Push-Location out
if (Test-Path "../private-pdf-studio-windows.zip") {
    Remove-Item "../private-pdf-studio-windows.zip" -Force
}
& 'powershell' -NoProfile -Command "Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('.', '../private-pdf-studio-windows.zip')"
Pop-Location
Log-Step "Windows ZIP created: private-pdf-studio-windows.zip"

# Build Android (if Java and Gradle are available)
Log-Info "Checking for Android build tools..."
try {
    $gradleVersion = gradle --version
    Log-Step "Gradle found. Building Android APK..."
    npm run android:release
    Log-Step "Android APK built successfully"
} catch {
    Log-Error "Gradle not found. Skipping Android build."
    Log-Info "Install Android SDK and Gradle to build Android version"
}

# Create distribution directory
Log-Step "Organizing distribution files..."
if (-not (Test-Path "dist")) {
    New-Item -ItemType Directory -Path "dist" | Out-Null
}

Copy-Item "private-pdf-studio-windows.zip" "dist/" -Force -ErrorAction SilentlyContinue

# Find and copy APK if it exists
$apkFiles = Get-ChildItem -Path "android/app/build/outputs/apk/release" -Filter "*.apk" -ErrorAction SilentlyContinue
if ($apkFiles) {
    Copy-Item $apkFiles[0].FullName "dist/private-pdf-studio-android.apk" -Force
}

# Summary
Write-Host ""
Write-Host "======================================"
Write-Host "✓ Deployment preparation complete!" -ForegroundColor Green
Write-Host "======================================"
Write-Host ""

Write-Host "Distribution files:"
Get-ChildItem "dist/" -ErrorAction SilentlyContinue | Format-Table -AutoSize

Write-Host ""
Write-Host "Next steps:"
Write-Host "1. Review the built files in ./dist/"
Write-Host "2. Create a GitHub release with these files"
Write-Host "3. Deploy to Vercel with: vercel --prod"
Write-Host ""
