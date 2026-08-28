# Private PDF Studio v1.0.0

**Release Date:** August 28, 2026

**Edit privately. Process locally.**

## 🎉 Initial Release

This is the first official release of Private PDF Studio! A production-quality PDF editor that runs entirely in the browser with no server, no account, and no upload step.

---

## ✨ Features

### Document Viewing
- ✅ Virtualised rendering for large documents
- ✅ Zoom 25%–400%, fit-width, fit-page, actual size
- ✅ Pinch-zoom and Ctrl+wheel support
- ✅ Thumbnail rail and page navigation
- ✅ Fullscreen mode
- ✅ Light/dark/system theme support

### Page Management
- ✅ Drag and keyboard reordering
- ✅ Delete, duplicate, rotate pages
- ✅ Insert blank pages (A4/Letter/Legal/A3/A5/Tabloid/custom)
- ✅ Extract ranges
- ✅ Multi-select with Shift and Ctrl

### Merge & Split
- ✅ Combine multiple documents
- ✅ Preserve page sizes, orientations, and rotation
- ✅ Split by range (`1-5`, `1,3,7`, `1-3,8-10`)
- ✅ One file per page or fixed-size chunks

### Editing & Annotation
- ✅ Text boxes with standard-14 fonts
- ✅ Font size, weight, style, alignment, color, background
- ✅ Freehand pen and highlighter
- ✅ Shapes: rectangles, ellipses, lines, arrows
- ✅ Sticky notes
- ✅ Text markup: highlight, underline, strikethrough
- ✅ Image placement with crop (PNG/JPEG/WebP)

### Forms & Signature
- ✅ AcroForm filling: text, multiline, checkbox, radio, dropdown
- ✅ Optional form flattening
- ✅ Signature pad with per-stroke undo
- ✅ Transparent PNG signature output
- ✅ Reusable saved signatures

### Document Management
- ✅ Metadata viewing and editing
- ✅ Remove metadata (includes XMP packet stripping)
- ✅ Text and image watermarks
- ✅ Watermarks over or behind content
- ✅ Full-text search with highlighting

### Redaction
- ✅ Two clearly separated redaction modes
- ✅ Trade-off warnings at point of use
- ✅ Automatic post-export verification

### Infrastructure
- ✅ Undo/redo with gesture coalescing
- ✅ Crash recovery via IndexedDB
- ✅ Recent documents tracking
- ✅ Command palette (Ctrl+K)
- ✅ Full keyboard shortcut coverage
- ✅ Batch processing support

### Deployment
- ✅ Installable PWA with offline support
- ✅ Android packaging via Capacitor
- ✅ Static deployment-ready (no backend required)

---

## 🔒 Privacy & Security

**Your data stays on your device:**
- No files uploaded to servers
- No accounts required
- No tracking or analytics
- No cookies (except essential PWA cookies)
- All processing happens in your browser
- Open source and auditable

---

## 📦 Download & Installation

### 🌐 Web Version (Recommended)
**[Open Private PDF Studio](https://private-pdf-studio.vercel.app)**
- No installation needed
- Works on any device with a browser
- Offline support available

### 🪟 Windows
- **Option A:** Use PWA installation (click Install in browser)
- **Option B:** Download [private-pdf-studio-windows.zip](https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-windows.zip)
  - Extract and open `index.html` in your browser

### 📱 Android
- Download [private-pdf-studio-android.apk](https://github.com/yourusername/private-pdf-studio/releases/download/v1.0.0/private-pdf-studio-android.apk)
- Enable "Unknown Sources" in Settings
- Install the APK

See [Installation Guide](./INSTALLATION.md) for detailed instructions.

---

## 🛠️ Tech Stack

- **Framework:** Next.js 15
- **UI:** React 19 with TypeScript
- **Styling:** Tailwind CSS
- **State Management:** Zustand
- **PDF Processing:** PDF.js (rendering), pdf-lib (manipulation)
- **Mobile:** Capacitor for Android
- **Testing:** Vitest with React Testing Library

---

## 🐛 Known Limitations

### PDF Compatibility
- Scanned PDFs (image-based): Text search and OCR not available
- Some exotic PDF features may not be supported
- Maximum file size depends on available device memory (typically 1-2GB)

### Browser-Dependent
- Performance and compatibility vary by browser
- Some features require modern browser APIs
- Offline mode uses IndexedDB (not encrypted)

### Android-Specific
- Capacitor sandboxes file access
- Storage limited to app's private directory
- Some system features may not be available

---

## 📊 Performance

- **Fast startup:** Loads and ready in <1 second (web)
- **Efficient rendering:** Only visible pages are rasterized
- **Memory optimized:** 500-page document = 5-page memory cost
- **Offline ready:** Full functionality without internet connection

---

## 🔄 What's Next?

Planned improvements for future releases:
- Google Play Store distribution
- F-Droid availability
- Handwriting recognition
- OCR for scanned documents
- Advanced compression options
- Collaborative editing (local network)
- Custom PDF templates
- Advanced security features (password protection)

---

## 🙏 Contributors

This project was built by a small team dedicated to user privacy and open-source software.

See [CONTRIBUTING.md](./CONTRIBUTING.md) to contribute!

---

## 📄 License

MIT License - See [LICENSE](./LICENSE) for details

---

## 🔗 Links

- **Website:** [private-pdf-studio.vercel.app](https://private-pdf-studio.vercel.app)
- **GitHub:** [github.com/yourusername/private-pdf-studio](https://github.com/yourusername/private-pdf-studio)
- **Installation:** [INSTALLATION.md](./INSTALLATION.md)
- **Security:** [SECURITY.md](./SECURITY.md)
- **Contributing:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Privacy Policy:** See [README.md](./README.md#privacy-model)

---

## 📢 Feedback

Have suggestions or found a bug? Please:
- **Report bugs:** [GitHub Issues](https://github.com/yourusername/private-pdf-studio/issues)
- **Request features:** [GitHub Discussions](https://github.com/yourusername/private-pdf-studio/discussions)
- **General feedback:** Open an issue with the `question` label

---

**Thank you for using Private PDF Studio!** 🎉

Your privacy is our priority. Edit securely, locally, and completely offline.
