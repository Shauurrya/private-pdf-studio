#!/bin/bash

# Private PDF Studio - Deployment Script
# This script builds and prepares the project for deployment

set -e

echo "🚀 Private PDF Studio Deployment Script"
echo "======================================"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Functions
log_step() {
    echo -e "${GREEN}✓${NC} $1"
}

log_error() {
    echo -e "${RED}✗${NC} $1"
}

log_info() {
    echo -e "${YELLOW}ℹ${NC} $1"
}

# Check prerequisites
log_info "Checking prerequisites..."

if ! command -v node &> /dev/null; then
    log_error "Node.js is not installed"
    exit 1
fi
log_step "Node.js $(node --version) found"

if ! command -v npm &> /dev/null; then
    log_error "npm is not installed"
    exit 1
fi
log_step "npm $(npm --version) found"

# Install dependencies
log_step "Installing dependencies..."
npm ci

# Copy PDF.js assets
log_step "Copying PDF.js assets..."
node scripts/copy-pdf-worker.mjs

# Run tests
log_info "Running tests..."
npm run test:coverage || log_error "Tests failed"

# Run linting
log_step "Running linter..."
npm run lint

# Type checking
log_step "Running type check..."
npm run typecheck

# Build web version
log_step "Building web version..."
npm run export:static

# Create Windows distribution
log_step "Creating Windows distribution..."
cd out
zip -r ../private-pdf-studio-windows.zip . > /dev/null 2>&1
cd ..
log_step "Windows ZIP created: private-pdf-studio-windows.zip"

# Build Android
log_info "Building Android APK..."
if command -v gradle &> /dev/null; then
    npm run android:release
    log_step "Android APK built successfully"
else
    log_error "Gradle not found. Skipping Android build."
    log_info "Install Android SDK and Gradle to build Android version"
fi

# Create distribution directory
log_step "Organizing distribution files..."
mkdir -p dist
cp private-pdf-studio-windows.zip dist/ 2>/dev/null || true
find android/app/build/outputs/apk/release -name "*.apk" -exec cp {} dist/private-pdf-studio-android.apk \; 2>/dev/null || true

# Summary
echo ""
echo "======================================"
echo -e "${GREEN}✓ Deployment preparation complete!${NC}"
echo "======================================"
echo ""
echo "Distribution files:"
ls -lh dist/ 2>/dev/null || log_error "No distribution files found"
echo ""
echo "Next steps:"
echo "1. Review the built files in ./dist/"
echo "2. Create a GitHub release with these files"
echo "3. Deploy to Vercel with: vercel --prod"
echo ""
