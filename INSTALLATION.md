# Installation Guide - Private PDF Studio

**Edit privately. Process locally.**

Choose the best option for your platform:

---

## 🌐 Web Version (Recommended)

### Quick Start - No Installation Required
Simply visit the hosted version in your browser:

**👉 [Private PDF Studio Live](https://private-pdf-studio.vercel.app)**

**Advantages:**
- ✅ No installation needed
- ✅ Always up-to-date
- ✅ Works on any device with a browser
- ✅ Full offline support once loaded

**Supported Browsers:**
- Chrome/Chromium 90+
- Firefox 88+
- Safari 14+
- Edge 90+

---

## 🪟 Windows Installation

### Option A: PWA Installation (Recommended)
1. Visit [Private PDF Studio Live](https://private-pdf-studio.vercel.app)
2. Click the **Install** button in your browser address bar
3. Choose "Install"
4. The app will be installed as a desktop application

### Option B: Download and Extract
1. Download `private-pdf-studio-windows.zip` from [GitHub Releases](https://github.com/yourusername/private-pdf-studio/releases)
2. Extract the ZIP file to your desired location
3. Open the extracted folder
4. Double-click `index.html` to open in your default browser

**OR** use a local server:
```bash
# Using Python (pre-installed on most Windows machines)
cd path\to\extracted\folder

# Python 3
python -m http.server 8000

# Python 2
python -m SimpleHTTPServer 8000
```
Then open `http://localhost:8000` in your browser.

**System Requirements:**
- Windows 7+
- 100MB free disk space
- Any modern browser (Chrome, Firefox, Safari, Edge)

---

## 📱 Android Installation

### Direct APK Installation
1. Download `private-pdf-studio-android.apk` from [GitHub Releases](https://github.com/yourusername/private-pdf-studio/releases)
2. Transfer the APK file to your Android device
3. On your Android device:
   - Go to **Settings** → **Security**
   - Enable **"Unknown Sources"** (or **"Install unknown apps"**)
   - Open your file manager and find the APK file
   - Tap to install
4. Open the app from your app drawer

### Via Google Play Store
Coming soon! [Follow releases](https://github.com/yourusername/private-pdf-studio/releases) for updates.

**System Requirements:**
- Android 8.0 (API level 26) or higher
- 50MB free storage space
- Active internet connection (for first load only)
- Offline support available once loaded

**Permissions:**
The app requests:
- **File Access**: To read and save PDFs
- **Camera**: Optional, for signature capture (if enabled)

---

## 🛠️ Developer Installation

### Prerequisites
- Node.js 20.0.0 or higher
- npm (comes with Node.js)
- Git

### Setup
```bash
# Clone the repository
git clone https://github.com/yourusername/private-pdf-studio.git
cd private-pdf-studio

# Install dependencies
npm install

# Start development server
npm run dev
```

The app will open at `http://localhost:3000`

### Build for Production
```bash
# Web version (static export)
npm run build
npm run export:static

# Android version
npm run android:release
```

See [Development Guide](./README.md#development) for more details.

---

## 📋 First Steps

After installation, here's what you can do:

1. **Open a PDF**: Drag and drop or click to select a PDF file
2. **View**: Use zoom controls, thumbnail rail, and navigation
3. **Edit**: 
   - Add text, shapes, annotations
   - Merge multiple PDFs
   - Sign documents
   - Redact sensitive information
4. **Export**: Download your edited PDF

---

## 🆘 Troubleshooting

### "App won't load in browser"
- Clear browser cache (Ctrl+Shift+Delete)
- Try a different browser
- Check your internet connection
- Disable browser extensions that block scripts

### "Can't open PDF file"
- Ensure the file is a valid PDF (not corrupted)
- Try a smaller PDF first to test
- File size limit is typically 2GB (depends on available RAM)

### "Android installation fails"
- Check available storage space
- Ensure you have enabled "Unknown Sources" in security settings
- Try downloading the APK again
- Restart your device

### "Performance is slow"
- Close other browser tabs
- Reduce zoom level
- Try a smaller PDF file
- Update your browser to the latest version

### "Offline doesn't work"
- First time using the app? Visit the web version online first
- Clear app cache and reload
- On Android: Ensure you have sufficient storage

### "Can't find where it saved my file"
- **Browser**: Check your Downloads folder
- **Android**: Files saved in app's internal storage
  - Use file manager: `Android/data/com.privatepdfstudio/files/Documents/`

---

## 🔒 Privacy & Security

**Your data stays on your device:**
- No files are uploaded to any server
- No accounts required
- No tracking or analytics
- No cookies (except necessary ones for PWA)
- All processing happens in your browser

[Read full privacy policy](./README.md#privacy-model)

---

## 📞 Need Help?

- **Bug Report**: [GitHub Issues](https://github.com/yourusername/private-pdf-studio/issues)
- **Feature Request**: [GitHub Discussions](https://github.com/yourusername/private-pdf-studio/discussions)
- **Documentation**: [README.md](./README.md)

---

## ✅ Version Information

- **Current Version**: 1.0.0
- **Last Updated**: August 2026
- **License**: MIT
