# content-site-template

The Next.js site template for a multi-tenant AI site generator platform. Every customer site is a separate Vercel deploy of this same template, reading its own content from S3. Solo project; owner is the only developer.

**Full project context, decisions and history live in the `CLAUDE.md` of site-generator-api.** If that repo is attached to this session, read it first.

## How to work with me

- **You are running remotely (Claude Code on the web)** on a clone of this GitHub repo. You have no access to my PC, my `.env.local`, S3, or Vercel.
- **Test what you can in your sandbox:** linting, type checks, and `npm run build` (static mode). Don't try to reach real services (S3, the API, Vercel) or build workarounds for them; I do integration testing locally. When you hand me a change, say what you tested and what I should check in the browser.
- **Never commit secrets** (login secrets, AWS keys, `.env.local`). If you find any already in the code, flag them to me.
- **Explain the plan before changing anything.** For anything beyond a small fix, describe what you'll change and in which files, and wait for my OK.
- Put changes on a branch with clear commit messages; never push to `main`. Tell me what to run or check locally to verify.
- Prefer explicit, extensible design, but don't over-engineer. No backward-compatibility shims.
- When showing code in chat rather than editing, give complete files, not fragments.
- **Never run `npm audit fix --force`** (it can jump Next.js a major version). Don't upgrade Next.js or other major dependencies without asking.

## Recording decisions

Sessions don't remember each other. When we decide something or finish a feature, update this file in the same branch (and the API repo's `CLAUDE.md` too if it's attached and the decision is platform-wide).

## The platform

| Repo | Role |
|---|---|
| site-generator-api | FastAPI backend: generates content with AI, stores it in S3, publishes to Vercel |
| site-generator-admin | Next.js admin that drives the API |
| content-site-template (this one) | Renders each site from its S3 files |

GitHub: `coder2074/site-generator-api`, `coder2074/site-generator-admin`, `coder2074/content-site-template`.

Features usually span all three. When another repo is attached, plan across them; otherwise note what the other repos need under "Open items".

## Tech and local dev

- Next.js 16.1.1, Node 20, static export by default. Local dev runs in WSL Ubuntu on port 3001 (pinned).
- Live sites using this template: smarthomewarrior.com and garagewoodshop.com (static), ruvianorecipes.com (server-rendered, email magic-link login, author alias "Nonna's Kitchen").

## Build mode: `NEXT_PUBLIC_SERVER_RENDERED`

- Not set or false: static site (`output: 'export'`), no login: the sign-in form is swapped for an empty stub via Turbopack `resolveAlias`, the proxy doesn't run and the Sign out link renders nothing. The default for local dev.
- `true`: server-rendered with login; `proxy.ts` reads `access-control.json` from S3 to decide which pages need login and answers the sign-in endpoints.
- Deployed sites: the API sets this (`true` with access control on, else `false`) plus `SITE_ID`, `SITE_LOGIN_SECRET`, `SITE_LOGIN_API_URL`, `SITE_READ_AWS_ACCESS_KEY_ID`, `SITE_READ_AWS_SECRET_ACCESS_KEY` on Vercel at publish, via `VercelService.build_env_vars()`.
- `next.config.mjs` must test `=== 'true'`.
- Local login testing: `.env.example` lists the four variables; the local API needs `SITE_LOGIN_ALLOW_LOCALHOST=true` so links can point at `http://localhost:3001` (API `CLAUDE.md` → Open items).
- After changing `.env.local`: stop the server, `rm -rf .next`, `npm run dev`.

## Login sites: access control

- Rules live once in `lib/accessControl.ts`: `decideAccess()` for `proxy.ts`, `robotsRules()` for `app/robots.ts`, `isPublicPath()` for `app/sitemap.ts`. Tests: `npm test` (vitest, `lib/accessControl.test.ts`).
- `access-control.json`: `enabled`, `mode` (`full` | `protected_routes` | `public_routes`), route lists (`/blog(.*)` = that path and everything under it, else exact; trailing slash ignored), `public_home`.
- The proxy fails closed: an unreadable file (missing, non-2xx, network error, bad JSON, no `CONTENT_BASE_URL`, unknown mode) means sign-in for everything except `/sign-in/`, `/robots.txt`, `/sitemap.xml`. Signed-out visitors get a 307 to `/sign-in/`.
- `public_home`: a signed-out visitor to `/` gets `components/PublicHome.tsx` (hero + About from `site-content.json`, a "Sign in" button; same URL, 200). The proxy marks the request with the `x-public-home` header (it strips any incoming one) and `app/page.tsx` checks it before reading `site-config.json`, so nothing behind the login can reach that page. Hero and About are shared components (`HomeHero`, `HomeAbout`).
- Sign-in page: `noindex, nofollow` (metadata + `X-Robots-Tag` from the proxy); robots.txt never disallows it, so search engines can see the noindex.
- robots.txt and the sitemap are built at publish from `access-control.json` on server-rendered builds only; static builds ignore it and are unchanged. Login sites need Publish Changes after an access control change for these two.
- **Sign-in (email magic links, Dec 14; replaced Clerk):** no passwords and no third-party auth. `components/SignInForm.tsx` posts the email to `/auth/request-link/`; the emailed link opens `/sign-in/#token=…`, and the page takes the token out of the address bar and posts it to `/auth/verify/`, then goes to `?next=` (kept in localStorage, checked by `lib/signInRedirect.ts`) or `/`. `/auth/*` (POST only, same-origin `Origin` required) is answered by `proxy.ts` through `lib/authRoutes.ts`, which calls the API (`lib/siteLogin.ts`, `X-Site-Id` + `Authorization: Bearer SITE_LOGIN_SECRET`; route handlers can't be used because static builds export the same app). Verify sets `site_session` (`lib/session.ts`: base64url JSON {mid, email, exp} + HMAC-SHA256 with `SITE_LOGIN_SECRET`, Web Crypto, HttpOnly, `SameSite=Lax`, Secure on https, 14 days) and the non-secret `site_signed_in=1` that lets `components/SignOutLink.tsx` show "Sign out" in the footer. Signed in = valid cookie and the API says `is_member` (fetch cached 60 s, so a removed member is out within about a minute; Next keeps the last answer if the API is down). Missing login env vars = nobody is signed in and sign-in answers 503. Tests: `lib/session.test.ts`, `lib/authRoutes.test.ts`.
- **Private files (Dec 14):** a login site's whole S3 folder is private. `lib/siteFiles.ts`: on server-rendered builds every read (`lib/s3.ts`, the proxy, `lib/viewer.ts`, `app/icon.tsx`) goes through a pre-signed GET made with the read-only key (`SITE_READ_AWS_*`; SigV4 by hand with Web Crypto, no AWS SDK). A link is signed at the start of the hour and valid for two hours, so it stays the same for an hour and Next's fetch cache keeps working (files refresh at most hourly; `access-control.json` and the article list every 60 s). Missing key or unparseable `CONTENT_BASE_URL` on a login build = a clear error. `rewriteSiteLinks()` turns every link into the site's folder in the JSON files (logo, favicon, item images, markdown images, JSON-LD) into `/media/<path>`; `siteMediaPath()` does the same for built links (hero, category logos), and works in client components. og:image and JSON-LD get absolute `https://<domain>/media/…`. Static builds: all of this is a no-op (output checked against `main`).
- **`/media/<path>`** (proxy only, matcher `/media/:path*`): `canReadMedia()` allows images and videos only (never JSON, no `..`); `articles/<slug>/…` follows the article's visibility; `media/uploads/…` (library originals) members only; other site files (logo, favicon, category images) everyone. Allowed = 307 to a signed link (`Cache-Control: private, max-age=3600`), else 404.
- **Article visibility (Dec 14):** `access-control.json` → `default_visibility` (`public` | `members`, missing = `public`); each `site-config.json` article entry → `visibility` (`default` | `public` | `members`, missing = `default`); unknown values count as members. "Member" = signed in, decided only by `isMember()` in `lib/accessControl.ts`. Article pages (`/blog/<slug>/`) follow visibility, not the route lists (an unknown slug passes through to the 404); every other page, including `/blog/` and tag pages, follows the route lists as before. The proxy sets `x-site-member` (stripping any incoming one) and `articlesForVisitor()` (`lib/viewer.ts`) hides members-only articles from signed-out visitors on the home featured section, `/blog`, tag pages and related articles. The sitemap lists only public articles; robots.txt adds `Allow: /blog/<slug>/` for public articles on login sites (members-only slugs are never listed). Tests: `lib/articleVisibility.test.ts`, `lib/siteFiles.test.ts`.

## Content model

- No "site type". The template reads four S3 files per site: `site-config.json` (categories, pages and the article list, `ArticleMeta[]`), `site-content.json` (text and labels), `theme-config.json` (design, plus structure and visibility of home page sections), `access-control.json` (login; server-rendered mode only).
- **Settings rule:** structure and visibility settings go in `theme-config.json`; text and labels go in `site-content.json`.
- **Article type rule:** every article type is a base article plus an optional structured block. Outside a type's own detail and card-info components, code never branches on `article_content_type`; it looks the type up in a map: `components/articleDetail.tsx` (detail block + position above/below the body, used by `app/blog/[slug]/page.tsx`) and `components/articleCardInfo.ts` (card info, used by `ArticleCard`). Both maps `satisfies` a record over the structured types in `lib/types.ts` (`keyof ArticleContentTypeData`, `keyof ArticleCardInfo`), so adding a type there without its component fails `npm run build`. Keep `lib/types.ts` in step with the API's models: the API test snapshot `tests/snapshots/article_types.json` changes whenever they do.
- **Pages:** Category → Page with cards. Each card's content type picks its layout: `physical_product`, `service_offer`, `place`, `person`, `list_item`.
- **Articles:** each has an `article_content_type`: `how_to`, `beginner_guide`, `buyers_guide`, `diy_project`, `product_review`, `recipe`, `portfolio_item`.
- Structured article types carry their data in `content_type_data.<type>` (e.g. `content_type_data.recipe`, rendered by `RecipeCard` below the body; `content_type_data.portfolio_item`, rendered by `PortfolioItemCard` above the body) plus a `schema` JSON-LD block for Google. The body is in `body_markdown`.
- **Card info:** the API writes an optional `card_info.<type>` on each article's `site-config.json` entry (e.g. `card_info.portfolio_item`: status, link, link_label, price). `ArticleCard` renders the type's card-info component from `ARTICLE_CARD_INFO` (e.g. `PortfolioItemCardInfo`, next to `PortfolioItemCard`). Missing `card_info` = nothing shown.
- **One card:** `ArticleCard` is used everywhere: `grid` (home featured section, `/blog`, tag pages) and `compact` (related articles, via `RelatedContent`; a copy of the old row look). The title is a stretched link (`after:absolute after:inset-0`) so the whole card opens the article, and card-info links sit above it with `relative z-10` (a card can't be one big `<a>`).
- **Featured section:** `components.featuredArticles` in `theme-config.json`; `lib/featuredArticles.ts` resolves defaults (`DEFAULT_FEATURED_ARTICLES` = the original section: featured articles by `featured_order`, 3, 3 columns, 1.5rem gap), filters by type, picks `featured` or `newest`, and maps columns (1–4) to fixed Tailwind classes. Always 1 column on phones; a last row that isn't full stays left-aligned. Heading / "View all" text come from `site-content.json`.
- **Per-site labels:** `contentTypeLabels.<type>` in `site-content.json` (e.g. `portfolio_item.status.available = "Live"`), passed down as `contentTypeLabels` to `ArticleCard`, `RelatedContent` and the detail block; `portfolioStatusLabel()` falls back to `PORTFOLIO_STATUS_LABELS`.
- **Blog title:** `blogSection.title` in `site-content.json` names the article list everywhere: `/blog`, the article page's breadcrumb and "← All …" button, and tag pages (title, headline, button). One helper, `lib/blogSection.ts` (`blogTitle()`, fallback "Guides & Articles"; `customBlogTitle()` when a page keeps its own fallback, e.g. the tag headline "{tag} Guides").
- **Empty trust indicators:** new sites get `trustIndicators: []` (API defaults since Nov 20). Then the home trust badges row (unless the site has item stats), the footer's "Our Promise" column and the mobile menu's list are hidden. `components.trustBadges.enabled: false` hides the row regardless (admin: Theme Settings → Trust Badges).

- **Affiliate disclosure:** product and service pages (`CommercePage`) show `AffiliateDisclosure` above the first product link (comparison table or first item). Text: the page's `disclosure` (the API writes one for `physical_product` / `service_offer` pages), else the site's footer note (`footer.footer_note`, Content Settings). Pages with Amazon links (`cta[].merchant` / URL on an Amazon or amzn host, or the commerce source) also get "As an Amazon Associate I earn from qualifying purchases." unless the text has it (`lib/affiliateDisclosure.ts`). History: the page box was removed Mar 1 and the hard-coded footer line Apr 2; restored Dec 14. Site-wide coverage (e.g. the Amazon line on every page) is the footer note's job.

## SEO conventions

- Canonical URLs are absolute, with trailing slashes (fixed across smarthomewarrior in Apr 2026; keep it that way in new pages).
- Keep the sitemap in sync with real pages.

## Current focus: company landing page (template side)

Building balancedsoftwaredevelopment.com on the platform as a reusable feature. Design decided Nov 18; see "Current focus" in the API repo's `CLAUDE.md` for the fields, build approach and phases. Template work:
- ~~**Phase 2:**~~ Done Nov 18: a detail-page component for the new **`portfolio_item`** article type, following `RecipeCard`: status badge (`available` / `in_progress` / `coming_soon` / `completed` / `sold`), a link button using `link_label`, the `details` label/value list, and `price`. All fields optional. AI hero image for now. Add `PortfolioItemData` to `lib/types.ts` and a check next to `isRecipe` in `app/blog/[slug]/page.tsx`.
- ~~**Phase 3:**~~ Done Nov 19: card info on `ArticleCard` from `card_info` in the `site-config.json` article list, one card everywhere, a configurable featured section (`components.featuredArticles`), per-site status labels. Decided: **no layout switch and no new page types**; a landing page is the normal home page with sections turned off and the featured section filtered to `portfolio_item`. Existing sites look exactly the same unless they change the new settings (checked pixel-for-pixel against `main` with ruvianorecipes' files). Later: an email signup form that posts to the API.
- **Phase 4:** uploaded photo as hero (all article types), then a gallery component (`gallery`: media references with caption and alt text).

## Manual tests to run

The full list (all phases, API + admin + template) is in the API repo's `CLAUDE.md`. `npm run build` in the sandbox compiles and type-checks but stops at "Collecting page data" without the S3 content URL; a session can do a full static build by serving fixture JSON files locally and setting `CONTENT_BASE_URL` to that server (done for phase 3). Run the real build locally. Template-specific checks:
- [ ] Phase 2: a `portfolio_item` article page shows `PortfolioItemCard` above the body: status badge (dot + label), price, the button with `link_label` opening `link` in a new tab, the details list (stacked on mobile, two columns from `sm`). An item with no fields shows no card. Check a light and a dark theme.
- [ ] Phase 2: JSON-LD on the page is `CreativeWork` with the trailing-slash `url`.
- [ ] Phase 2: a recipe page shows the category badge next to cuisine and difficulty.
- [ ] Phase 3: with no new settings, the home page, `/blog`, a tag page and an article page with related articles look as before; clicking anywhere on a card opens the article; hover still lifts the card.
- [ ] Phase 3: with `featuredArticles` set (e.g. newest, `portfolio_item`, 4 items, 2 columns, no "View all"), the home page shows those cards with status badge, price and a "Visit site →" button (new tab; the rest of the card opens the article); 1 column on a phone. `enabled: false` hides the section.
- [ ] Phase 3: `contentTypeLabels.portfolio_item.status.available = "Live"` shows "Live" on cards, related articles and the article page. Check a light and a dark theme (the small badge uses the secondary background).
- [ ] Phase 3: also build in server-rendered mode (`NEXT_PUBLIC_SERVER_RENDERED=true`, ruvianorecipes) and check the same pages.
- [ ] Pre-launch cleanup (Nov 20): with no `blogSection.title`, an article page and tag page look as before. With `blogSection.title = "Projects"`: breadcrumb "Home > Projects > …", "← All Projects" on article and tag pages, tag title "Software Projects". Turn `components.trustBadges.enabled` off: the row under the hero is gone. A new site (empty `trustIndicators`): no "Our Promise" footer column, no trust row, no empty box at the bottom of the mobile menu.
- [ ] Affiliate disclosure (Dec 14): a product page with Amazon links shows the blue disclosure box above the comparison table with the page's text plus the Amazon Associate line; a page with only other merchants shows just the page's text; delete the page's `disclosure` and set a footer note: the box shows the footer note. Check a light and a dark theme.
- [ ] Public home page (Dec 14): full list in the API repo's `CLAUDE.md` ("Public home page for login sites"). Also run `npm test`.
- [ ] Email magic-link login (Dec 14): full list in the API repo's `CLAUDE.md` ("Email magic-link login"). Also run `npm test`.
- [ ] Article type consistency (Dec 14): a recipe page still shows ingredients and steps; a portfolio item still shows its card and card info (checked with a fixture build).
- [ ] Members-only articles and private files (Dec 14): full list in the API repo's `CLAUDE.md` ("Members-only articles and private S3 files"). Also run `npm test`.

## Open items

- [x] Launch blocker for login sites: S3 read with a read-only key on the server, images through `/media/` (Dec 14).
- [ ] Rename article `images/` folders to `media/` (decided Dec 14: later; the API copies library photos into `articles/<slug>/images/` today).
- [ ] Free previews of members-only articles, paid tiers, sign-up: not built (revisit when visitors can sign themselves up).

- [ ] Add a `.nvmrc` containing `20`.
- [ ] Add a comment block to `.env.local.example` (or README) covering build mode and the restart steps above (the login variables are in `.env.example` since Dec 14).
- [ ] Review `npm audit` critical items (report them; don't auto-fix).
- [x] Phase 2: `portfolio_item` detail component (`PortfolioItemCard`, Nov 18).
- [x] Recipe types: `category`, `difficulty: 'Easy' | 'Medium' | 'Hard'`; `RecipeCard` shows category (Nov 18).
- [x] Per-site status label overrides (`contentTypeLabels` in `site-content.json`) (Nov 19).
- [x] Pre-existing lint errors in `lib/types.ts` (`any`) and `RecipeCard.tsx` (unused `title`) (Nov 20).
- [ ] Remaining lint errors (pre-existing, 16): `react/no-unescaped-entities` in `app/privacy`, `app/terms`, `app/contact`, `app/[category]`, `BuyerGuide.tsx`; `no-explicit-any` in `LocationMap.tsx`, `lib/s3.ts`; `react-hooks/set-state-in-effect` in `Nav.tsx` (closing the menu on route change).
- [x] Phase 3: card info, one `ArticleCard`, configurable featured section (Nov 19).
- [x] The article page's breadcrumb and back button (and tag pages) use `blogSection.title` (Nov 20).
- [ ] With no `blogSection.title`, the tag headline still says "{tag} Guides" and the related-pages heading "Related Guides" (kept so existing sites don't change).
- [ ] Phase 4: uploaded hero image, then gallery.
- [ ] Cleanup backlog (decided Dec 14, not built): build the footer affiliate disclosure automatically from the site's `affiliate-config.json` (the template doesn't read that file yet). Always show a general affiliate disclosure when any program is enabled, and add "As an Amazon Associate I earn from qualifying purchases." only when Amazon is enabled. The footer note (`footer.footer_note`) stays as an optional extra. The API currently enables Amazon on every new site, so that needs fixing first (see Known issues in the API repo's `CLAUDE.md`).

## History

- **Nov 18:** phase 2: `PortfolioItemCard` for `portfolio_item` (above the body), types in `lib/types.ts`, recipe `category` + difficulty type, category badge in `RecipeCard`.
- **Nov 19:** phase 3: `card_info` types and `PortfolioItemCardInfo`; type → component maps (`articleCardInfo.ts`, `articleDetail.tsx`; the article page no longer checks types); one `ArticleCard` with `grid` / `compact` variants and a stretched title link, used by `RelatedContent` too; `components.featuredArticles` + `lib/featuredArticles.ts`; `contentTypeLabels` passed through the pages (category pages via `BasePage` and its extensions). Fixed the docs: the article list is in `site-config.json`.
- **Nov 20:** pre-launch cleanup: `lib/blogSection.ts`; the article page's breadcrumb and back button and tag pages use `blogSection.title` ("Guides & Articles" fallback); empty `trustIndicators` hide the footer column, trust row and mobile-menu list; fixed the `any` in `lib/types.ts` and `RecipeCard`'s unused `title`. Checked with fixture builds: an existing-style site's static output is identical to `main` apart from build ids.
- **Dec 14:** affiliate disclosure back on product and service pages (`AffiliateDisclosure`, `lib/affiliateDisclosure.ts`): the page's `disclosure`, else the footer note, plus Amazon's required line on pages with Amazon links. Checked with a fixture build (screenshot of the box above the comparison table).
- **Dec 14:** article type consistency: `ARTICLE_DETAIL` / `ARTICLE_CARD_INFO` `satisfies` a record over the structured types, so a missing component fails the build; `RecipeData.ingredients` / `instructions` required, as in the API. Checked with a fixture build (recipe and portfolio pages render).
- **Dec 14:** Clerk replaced by email magic links: `@clerk/nextjs`, `AuthProvider` and the Clerk form removed; `SignInForm` (email → link → verify), `/auth/request-link|verify|sign-out` in `proxy.ts` (`lib/authRoutes.ts`), `lib/session.ts` (HMAC cookie), `lib/siteLogin.ts` (API calls, member check cached 60 s), `lib/signInRedirect.ts`, `SignOutLink`; the proxy redirect now adds `?next=`. Checked with a server-rendered fixture build and a mocked API in a browser: sign in lands on the page asked for, a reused link is refused, a removed member is redirected after ~60 s, sign out works. 67 vitest tests.
- **Dec 14:** members-only articles and private files on login sites: `lib/siteFiles.ts` (signed reads with the read-only key, `/media/` links), `/media/` route in the proxy, article visibility (`default_visibility`, per-article `visibility`), `lib/viewer.ts` hides members-only articles from signed-out visitors' lists, sitemap and robots follow visibility. Checked with fixture builds: the static output's visible HTML and file list match `main` (only RSC chunk numbering differs); a server-rendered build against a fake private S3 (unsigned reads refused) gave signed-out visitors the public article (200, images as `/media/…`, absolute JSON-LD image), 307 to sign-in for members-only and site-default-members articles, 404 for their images, library originals and JSON; lists showed only the public article; signed in, everything opened and `/media/` redirected to signed links. 98 vitest tests.
- **Dec 14:** public home page for login sites: `lib/accessControl.ts` (shared rules, 32 vitest tests), fail-closed proxy, `PublicHome` (hero + About + Sign in), `noindex` sign-in page, robots.txt and sitemap from the access rules. Checked with fixture builds: a static site's output matches `main` except the unused sign-in page (now noindex); a server-rendered build served locally gave `/` 200 public home with no article text, articles 307 to `/sign-in/`, fail-closed redirects with the file missing or S3 unreachable.
