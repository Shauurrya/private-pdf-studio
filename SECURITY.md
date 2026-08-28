# Security Policy

## Reporting Security Vulnerabilities

**Please do not open public GitHub issues for security vulnerabilities.**

Instead, please report security vulnerabilities to the maintainers by sending an email to:
`security@example.com`

Please include the following information:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

We will acknowledge your report within 48 hours and provide an estimated timeline for a fix.

---

## Security Statement

### Our Commitment

Private PDF Studio is designed with security and privacy as core principles:

1. **Client-Side Processing**: All PDF operations happen in your browser. No files are sent to external servers.
2. **No Backend**: There is no backend server to compromise or store your data.
3. **Open Source**: The code is publicly auditable to build trust and allow security researchers to review it.
4. **No Tracking**: We don't track users or collect analytics data.

### What We Do NOT Do

- ❌ Store your PDFs on any server
- ❌ Collect personally identifiable information
- ❌ Use cookies for tracking (only essential PWA cookies)
- ❌ Send telemetry or usage data
- ❌ Third-party integrations that could leak data

---

## Security Best Practices

### For Users

1. **Keep Your Browser Updated**
   - Security patches for your browser are critical
   - Enable automatic updates

2. **Use Trusted Networks**
   - Avoid using public WiFi for sensitive PDFs
   - Use a VPN if on untrusted networks

3. **Browser Extensions**
   - Some extensions may interfere with the app
   - Disable unnecessary extensions when using Private PDF Studio

4. **Verify Files Before Opening**
   - Only open PDFs from trusted sources
   - Malicious PDFs may exploit browser vulnerabilities

5. **Cache Management**
   - Clear browser cache regularly
   - Temporary files are stored in browser memory/cache

### For Developers

1. **Dependency Management**
   - All dependencies are regularly audited
   - Run `npm audit` to check for vulnerabilities
   - Pinned versions for reproducibility

2. **Code Review**
   - All changes require peer review
   - Security-sensitive changes require additional review

3. **Testing**
   - Unit tests for all features
   - Security-focused test cases
   - Coverage goals: >80%

---

## Known Limitations

### PDF.js Security

- PDF.js is used for rendering PDFs
- Known PDF vulnerabilities may affect rendering but not data storage
- PDFs are never sent to external services for processing

### Browser Limitations

- Security depends on browser implementation
- Older browsers may have unpatched vulnerabilities
- JavaScript sandboxing is browser-dependent

### Offline Mode

- Offline functionality uses IndexedDB (local storage)
- Local storage is not encrypted
- Delete app data through browser settings if needed

---

## Vulnerability Disclosure Timeline

Upon receipt of a vulnerability report:

1. **Initial Response** (within 48 hours): Acknowledge receipt and confirm details
2. **Assessment** (1-7 days): Determine severity and impact
3. **Development** (as needed): Fix the vulnerability
4. **Testing** (1-3 days): Thoroughly test the fix
5. **Release** (within 30 days): Publish patched version
6. **Disclosure** (after patch release): Public disclosure of vulnerability
7. **Credit** (upon request): Acknowledge reporter in release notes

---

## Supported Versions

Security patches are provided for:
- Latest major version
- Previous major version (limited support)

Example:
- Version 2.x: Full support
- Version 1.x: Security fixes only (30 days after 2.0)
- Version 0.x: No support

---

## Security Audit History

- **Version 1.0.0** (Aug 2026): Initial security review completed
  - No critical vulnerabilities found
  - [Link to audit report - if available]

---

## Dependencies

All dependencies are vetted for security:

- **pdf-lib**: PDF creation and manipulation
- **pdfjs-dist**: PDF rendering
- **next.js**: Framework and security features
- **react**: UI framework
- **zustand**: State management

Regular security audits of dependencies:
```bash
npm audit
npm audit --fix
```

---

## Third-Party Services

Private PDF Studio uses NO third-party services for:
- Data storage
- Analytics
- Crash reporting
- Error tracking

---

## Browser Security Features Used

1. **Content Security Policy (CSP)**: Prevents inline script execution
2. **X-Frame-Options**: Prevents clickjacking
3. **X-Content-Type-Options**: Prevents MIME sniffing
4. **Referrer-Policy**: Controls referrer information
5. **Strict-Transport-Security**: Enforces HTTPS

---

## Data Retention

- **In Browser**: Data persists in browser storage until explicitly cleared
- **In Memory**: Data is cleared when browser is closed
- **On Server**: No data is stored on any server
- **In Local Files**: Only files you download are stored locally

---

## Compliance

- ✅ GDPR Compliant (no personal data collected)
- ✅ HIPAA Compatible (processes data locally)
- ✅ CCPA Compliant (no data sharing)
- ✅ MIT License

---

## Regular Security Reviews

Security reviews are conducted:
- Before each major release
- After dependency updates with known vulnerabilities
- Quarterly for general code review
- Ad-hoc for reported vulnerabilities

---

## Contact

- **Security Issues**: security@example.com
- **General Support**: support@example.com
- **GitHub Issues**: [GitHub Issues Page](https://github.com/yourusername/private-pdf-studio/issues)

---

Last Updated: August 2026
