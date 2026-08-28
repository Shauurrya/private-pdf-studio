# Vercel Deployment Setup Guide

This guide will help you deploy Private PDF Studio to Vercel.

## Prerequisites

- Vercel account (free at https://vercel.com)
- GitHub account with the repository
- Vercel CLI installed (optional but recommended)

## Method 1: Automatic GitHub Integration (Recommended)

### Step 1: Connect GitHub to Vercel
1. Go to [Vercel Dashboard](https://vercel.com/dashboard)
2. Click "New Project"
3. Select "Import Git Repository"
4. Connect your GitHub account and authorize Vercel
5. Search for and select the `private-pdf-studio` repository

### Step 2: Configure Project Settings
1. **Project Name:** `private-pdf-studio` (or your preferred name)
2. **Framework Preset:** Next.js
3. **Root Directory:** `.` (default)
4. **Environment Variables:** None required (app has no backend)
5. Click "Deploy"

### Step 3: Automatic Deployments
Once set up, Vercel will automatically:
- Deploy on every push to `main` branch
- Create preview deployments for pull requests
- Generate unique preview URLs

Your live site will be available at:
- `https://private-pdf-studio.vercel.app` (or your custom domain)

---

## Method 2: Vercel CLI

### Step 1: Install Vercel CLI
```bash
npm install -g vercel
```

### Step 2: Link Your Project
```bash
# In the project directory
vercel link
```

Follow the prompts to:
- Link to your Vercel account
- Create or select your project
- Confirm build settings (should auto-detect Next.js)

### Step 3: Deploy
```bash
# Deploy to staging
vercel

# Deploy to production
vercel --prod
```

---

## Method 3: Manual Git Integration via Settings

If automatic setup doesn't work:

1. Go to [Vercel Dashboard](https://vercel.com/dashboard)
2. Select your project
3. Go to **Settings** → **Git**
4. Connect your GitHub repository manually
5. Configure build settings if needed

---

## Environment Variables

Private PDF Studio requires **NO environment variables** as it's completely client-side.

If you want to add any optional settings:

1. Go to project **Settings** → **Environment Variables**
2. Add variables (optional)
3. Redeploy the project

---

## Build Settings

Vercel should auto-detect these settings. If not, configure manually:

| Setting | Value |
|---------|-------|
| Framework | Next.js |
| Build Command | `npm run build` |
| Output Directory | `.next` |
| Install Command | `npm ci` |
| Dev Command | `npm run dev` |

---

## Custom Domain Setup

### Add a Custom Domain
1. Go to **Settings** → **Domains**
2. Click "Add"
3. Enter your domain (e.g., `pdf-editor.com`)
4. Follow DNS setup instructions

### DNS Configuration
Update your domain's DNS records to point to Vercel:
- Create a CNAME record pointing to Vercel's server
- Or use Vercel's nameservers for easier management

---

## SSL/HTTPS

✅ **Automatic** - Vercel provides free SSL certificates for all domains

---

## Monitoring & Analytics

### View Deployment Logs
1. Select your project
2. Go to **Deployments**
3. Click the deployment to view logs

### Monitor Performance
- **Web Analytics:** Settings → Web Analytics
- **Speed Insights:** View Core Web Vitals performance
- **Edge Network:** Check edge region performance

---

## Security Headers

The project includes security headers via `vercel.json`:
- ✅ Content-Security-Policy
- ✅ X-Frame-Options
- ✅ X-Content-Type-Options
- ✅ Referrer-Policy
- ✅ Strict-Transport-Security

These are configured and active by default.

---

## Static Export vs. Next.js

This project is configured for:
- **Development:** Full Next.js app (for convenience)
- **Production:** Static export (for maximum performance)

The static export is generated with:
```bash
npm run export:static
```

This creates a completely static site with NO server requirements.

---

## Troubleshooting

### Deployment Fails
1. Check build logs in Vercel dashboard
2. Ensure Node.js version is 20+
3. Try deploying locally first: `npm run build && npm start`
4. Check for errors in terminal output

### Site Is Slow
1. Check Web Vitals in Performance Analytics
2. Verify no large dependencies were added
3. Check if external resources are loading
4. Try a different Vercel region

### Environment Variables Not Working
1. Ensure variables are set in project Settings
2. Redeploy after adding variables
3. Check variable names (case-sensitive)

### Custom Domain Not Working
1. Verify DNS records are pointing to Vercel
2. Allow 24-48 hours for DNS propagation
3. Check domain configuration in Vercel settings

---

## GitHub Actions Integration

Vercel deployments are automatically triggered by:
- Pushes to `main` branch → Production deployment
- Pull requests → Preview deployment
- Tags starting with `v*` → Production deployment

See `.github/workflows/deploy.yml` for CI/CD configuration.

---

## Backup & Recovery

To rollback to a previous deployment:

1. Go to **Deployments** tab
2. Find the deployment you want to restore
3. Click the three dots (•••) menu
4. Select "Promote to Production"

---

## Performance Tips

1. **Optimize Images:** Use WebP format where possible
2. **Lazy Load:** Images and components load on demand
3. **Code Splitting:** Built-in Next.js optimization
4. **Compression:** Vercel compresses responses automatically
5. **CDN:** Content served from edge locations worldwide

---

## Bandwidth & Cost

**Free Tier (Hobby):**
- ✅ Unlimited deployments
- ✅ Unlimited bandwidth
- ✅ Free custom domains (with Vercel nameservers)
- ✅ SSL/HTTPS included

No server costs since the app is completely static after build!

---

## Advanced: Vercel Configuration

The project includes `vercel.json` with:
- Security headers
- Redirects
- Edge middleware (if needed)
- Custom cache headers

See `vercel.json` for details.

---

## Support

- **Vercel Docs:** https://vercel.com/docs
- **GitHub Issues:** https://github.com/yourusername/private-pdf-studio/issues
- **Vercel Support:** https://vercel.com/support

---

## Quick Checklist

- [ ] Vercel account created
- [ ] GitHub repository connected
- [ ] Project auto-deployed
- [ ] Live URL accessible
- [ ] Custom domain configured (optional)
- [ ] Analytics enabled (optional)
- [ ] GitHub Actions verified
- [ ] Release notes updated

---

**Deployment complete!** 🚀

Your Private PDF Studio is now live and accessible to everyone.
