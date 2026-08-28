# ANTIGRAVITY: Deploy Private PDF Studio - COMPLETE PROMPT

You are the deployment automation agent for Private PDF Studio. Execute this deployment end-to-end.

---

## MISSION STATEMENT

Deploy Private PDF Studio (a privacy-first PDF editor) to three platforms:
1. **Web** via Vercel deployment
2. **Windows** via GitHub release (static ZIP)
3. **Android** via GitHub release (APK)

Then provide three download links for users.

**Project Details:**
- Name: Private PDF Studio
- Tech: Next.js 15 + React 19 + Capacitor for Android
- Repository: Already public on GitHub
- All supporting docs: Already created in project root

---

## PHASE 1: LOCAL VERIFICATION (5-10 minutes)

**Run these commands to verify everything works:**

```bash
# Navigate to project directory
cd C:\Users\letss\OneDrive\Desktop\PRIVATE_PDF_STUDIO

# Run quality checks
npm run test:coverage      # Tests must pass with >80% coverage
npm run lint               # No linting errors
npm run typecheck          # TypeScript compiles
npm audit                  # Check vulnerabilities

# Build everything locally to verify
npm run build              # Next.js production build
npm run export:static      # Static export for web
```

**Success Criteria:**
- ✅ All tests pass
- ✅ No ESLint errors
- ✅ TypeScript compiles
- ✅ Builds complete without errors
- ✅ `out/` directory created with index.html

**If anything fails:** Fix errors and re-run until all pass.

---

## PHASE 2: VERCEL WEB DEPLOYMENT (5-15 minutes)

**Option A: Automatic GitHub Integration (Recommended)**

1. Go to https://vercel.com/dashboard
2. Create account or log in
3. Click **"New Project"**
4. Click **"Import Git Repository"**
5. Click **"Connect GitHub"**
6. Authorize Vercel to access GitHub
7. Search for and select: **private-pdf-studio**
8. Configure:
   - **Project Name:** `private-pdf-studio`
   - **Framework:** Next.js (auto-selected)
   - **Root Directory:** `.` (default)
   - **Environment Variables:** Leave empty (no backend)
9. Click **"Deploy"**
10. Wait 2-5 minutes for deployment
11. Copy the generated URL (e.g., `https://private-pdf-studio.vercel.app`)

**Test the Vercel deployment:**
```bash
# Open in browser and test:
# https://private-pdf-studio.vercel.app

✅ Check:
- Website loads
- No console errors
- Can upload PDF
- Can edit PDF
- Can export/download
- Mobile responsive
- Dark mode works
- Offline access works
```

**Success Criteria:**
- ✅ Vercel URL created (will be like: `private-pdf-studio.vercel.app`)
- ✅ Website loads without errors
- ✅ All features functional
- ✅ PWA installable (Install button visible in address bar)

**Store the Vercel URL:** You'll need this later

---

## PHASE 3: ANDROID BUILD (10-20 minutes)

**Prerequisites Check:**
```bash
# Verify Android tools are installed
java -version              # Should show Java 17+
gradle --version          # Should show Gradle version
```

If not installed:
- Download Android Studio: https://developer.android.com/studio
- Install Java JDK 17+
- Let Android Studio install SDK and Gradle

**Build Android APK:**

```bash
# From project root:
npm run android:release

# Wait for build to complete (5-10 minutes)
# APK will be generated at:
# android/app/build/outputs/apk/release/app-release.apk
# OR
# android/app/build/outputs/apk/release/app-release-unsigned.apk
```

**Find the APK file:**
```bash
# Locate the generated APK:
find android/app/build/outputs/apk/release -name "*.apk"

# Copy it to project root for easier access:
# Windows:
copy "android\app\build\outputs\apk\release\app-release.apk" "private-pdf-studio-android.apk"

# Unix/Mac/Linux:
cp android/app/build/outputs/apk/release/app-release.apk private-pdf-studio-android.apk
```

**Success Criteria:**
- ✅ APK file generated
- ✅ File size: 50-100 MB (reasonable)
- ✅ File path verified
- ✅ File copied to project root

**Optional: Test on Android Device**
- Transfer APK to Android phone
- Enable Settings → Security → "Unknown Sources"
- Install and open app
- Verify it works

---

## PHASE 4: WINDOWS DISTRIBUTION (5 minutes)

**Build Static Export (if not already done):**

```bash
npm run export:static

# Verifies: out/ directory with index.html exists
```

**Create Windows ZIP:**

```bash
# Windows PowerShell:
cd out
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(".", "../private-pdf-studio-windows.zip")
cd ..

# OR Unix/Linux/macOS:
cd out
zip -r ../private-pdf-studio-windows.zip .
cd ..

# OR Run automated script:
.\scripts\deploy.ps1    # Windows
./scripts/deploy.sh     # Unix
```

**Verify ZIP:**
```bash
# Check file was created:
ls -lh private-pdf-studio-windows.zip

# Should be ~20-30 MB

# Test extraction (optional):
# Extract to test folder, open index.html in browser
# Verify app works
```

**Success Criteria:**
- ✅ `private-pdf-studio-windows.zip` created
- ✅ File size: 20-30 MB
- ✅ Contains `index.html` at root
- ✅ Can extract and open in browser

---

## PHASE 5: CREATE GITHUB RELEASE (10 minutes)

**Prepare for Release:**

```bash
# Create a git tag (if not already done)
git tag v1.0.0
git push origin v1.0.0
```

**Create GitHub Release:**

1. Go to: https://github.com/yourusername/private-pdf-studio/releases
2. Click **"Draft a new release"**
3. Fill in:
   - **Tag version:** `v1.0.0`
   - **Release title:** `Private PDF Studio v1.0.0`
   - **Description:** Paste content from `RELEASE_NOTES.md`
   - **Is this a pre-release:** NO (uncheck)

4. **Upload Release Assets** (click "Attach binaries"):
   - [ ] Upload `private-pdf-studio-windows.zip`
   - [ ] Upload `private-pdf-studio-android.apk`

5. Click **"Publish release"**

**Verify Release Created:**
```
✅ Release shows on: github.com/yourusername/private-pdf-studio/releases/tag/v1.0.0
✅ Windows ZIP downloadable
✅ Android APK downloadable
✅ Release notes visible
```

**Success Criteria:**
- ✅ GitHub release published
- ✅ All assets uploaded and downloadable
- ✅ Release marked as "Latest"
- ✅ Download links working

---

## PHASE 6: FINAL VERIFICATION & PROVIDE LINKS

**Test All Three Versions:**

### 1. Test Web Version
```
URL: https://private-pdf-studio.vercel.app
✅ Website loads
✅ No console errors
✅ Can upload PDF
✅ Can edit and save
✅ Works on mobile
✅ Offline mode works
```

### 2. Test Windows ZIP
```
✅ Download from GitHub release
✅ Extract ZIP file
✅ Open index.html in browser
✅ All features work
✅ Can upload, edit, export
```

### 3. Test Android APK
```
✅ Download from GitHub release
✅ Transfer to Android device
✅ Install APK
✅ Open app
✅ All features work
✅ Can upload, edit, export
```

---

## FINAL DELIVERABLES: THREE DOWNLOAD LINKS

**After verification, provide these links to users:**

```markdown
# 📥 Download Private PDF Studio v1.0.0

## 🌐 Web Version (Recommended - No Installation)
[Open Private PDF Studio](https://private-pdf-studio.vercel.app)
- No installation needed
- Works in any browser
- Offline support
- Installable as PWA

## 🪟 Windows Version
[Download private-pdf-studio-windows.zip](https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-windows.zip)
- Extract ZIP to any folder
- Open index.html in your browser
- Works on Windows, macOS, Linux
- No installation required

## 📱 Android Version
[Download private-pdf-studio-android.apk](https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-android.apk)
- Download APK file
- Enable "Unknown Sources" in Settings
- Install like any Android app
- Works on Android 8.0+
```

---

## TROUBLESHOOTING

### Issue: Tests fail
**Solution:** 
- Run: `npm run test:coverage`
- Review test output
- Fix failing tests
- Rerun tests

### Issue: Vercel deployment fails
**Solution:**
- Check Vercel dashboard build logs
- Ensure Node.js 20+ is set
- Run `npm run build` locally to replicate
- Check for missing dependencies

### Issue: Android build fails
**Solution:**
- Ensure Java 17+ installed: `java -version`
- Ensure Gradle installed: `gradle --version`
- Run `npm run android:release` with verbose output
- Check Android SDK installation

### Issue: ZIP file won't create
**Solution:**
- Verify `out/` directory exists
- Verify `out/index.html` exists
- Try PowerShell script: `.\scripts\deploy.ps1`
- Or Bash script: `./scripts/deploy.sh`

### Issue: GitHub release fails
**Solution:**
- Ensure you have GitHub admin access
- Verify .apk and .zip files exist locally
- Try uploading files one at a time
- Check file sizes (should be reasonable)

---

## SUCCESS CHECKLIST

Complete this before finishing:

- [ ] Phase 1: All local tests pass
- [ ] Phase 2: Vercel URL created and website loads
- [ ] Phase 3: Android APK built and verified
- [ ] Phase 4: Windows ZIP created and verified
- [ ] Phase 5: GitHub release published with all assets
- [ ] Phase 6: All three versions tested and working
- [ ] Download links generated and verified
- [ ] Can provide users with 3 download options

---

## WHAT YOU PROVIDE AT THE END

1. **Vercel Web URL:**
   ```
   https://private-pdf-studio.vercel.app
   ```

2. **Windows Download Link:**
   ```
   https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-windows.zip
   ```

3. **Android Download Link:**
   ```
   https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-android.apk
   ```

4. **Summary Report:**
   - All platforms deployed
   - All tests passed
   - All links verified
   - Ready for users

---

## REFERENCE DOCUMENTS IN PROJECT

If you need detailed help:
- **INSTALLATION.md** - Full installation guide
- **VERCEL_SETUP.md** - Detailed Vercel guide
- **SECURITY.md** - Privacy & security info
- **CONTRIBUTING.md** - Developer guide
- **RELEASE_NOTES.md** - Full release notes
- **DEPLOYMENT_CHECKLIST.md** - Detailed checklist
- **scripts/deploy.sh** - Automated Unix script
- **scripts/deploy.ps1** - Automated Windows script

---

## EXECUTION COMMAND SUMMARY

```bash
# Phase 1: Verify
npm run test:coverage && npm run lint && npm run typecheck && npm run build

# Phase 2: Deploy to Vercel
# (Manual at vercel.com/dashboard)

# Phase 3: Build Android
npm run android:release

# Phase 4: Create Windows ZIP
# Run: .\scripts\deploy.ps1 (Windows) or ./scripts/deploy.sh (Unix)

# Phase 5: Create GitHub Release
# (Manual at github.com/yourusername/private-pdf-studio/releases)

# Phase 6: Verify & Report
# Test all three links and provide to users
```

---

## YOU'RE READY TO DEPLOY! 🚀

This prompt contains everything needed. Follow each phase in order. 

**Expected Timeline:** 30-60 minutes total
- Phase 1: 10 min
- Phase 2: 15 min
- Phase 3: 20 min
- Phase 4: 5 min
- Phase 5: 10 min
- Phase 6: 10 min

**Questions?** Check the reference documents in the project root.

**Success?** Provide the three download links to users!

---

**DEPLOY NOW!** ✅
