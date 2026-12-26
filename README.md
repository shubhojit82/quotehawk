# QuoteHawk

Site: `public/index.html`. Every push to `main` deploys to Netlify.

## One-time setup
1. Create an empty repository on GitHub (no README).
2. Netlify: create a site, copy its Project/Site ID, and create a personal access token.
3. GitHub repo > Settings > Secrets and variables > Actions, add
   `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID`. Never commit these.
4. In this folder (replace YOUR-USERNAME):

       git init -b main
       git config core.hooksPath .githooks
       chmod +x .githooks/post-commit
       git remote add origin https://github.com/YOUR-USERNAME/quotehawk.git
       git add .
       git update-index --chmod=+x .githooks/post-commit
       git commit -m "Initial QuoteHawk site"

   The commit pushes automatically.

## Daily use
    git pull --rebase
    # edit public/index.html, preview by opening it in a browser
    git add .
    git commit -m "Describe the change"
