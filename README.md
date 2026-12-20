# Hikka Divers backend

Express API for dive booking requests and the private staff inbox. The API stores bookings and sessions in SQLite. The website and staff screens are in [HikkaDivers-Frontend](https://github.com/Winsara-Ja/HikkaDivers-Frontend).

## Local development

Use Node.js 24.

```sh
npm ci
npm run admin:create -- admin
npm start
```

The API starts at `http://127.0.0.1:4175`, and the frontend host forwards requests to it. The admin creation command prints a generated password once. Enter it on the frontend’s `/admin` page. The local database defaults to `.local/hikka.sqlite`. Run `npm test` to verify the API.

## Render

When you are ready to deploy, create a [Render Blueprint](https://dashboard.render.com/blueprints) and select this repository’s `main` branch. Grant Render’s GitHub integration access to both Hikka Divers repositories. Review the services and estimated cost before applying the Blueprint.

The Blueprint sets up a public frontend web service and a private Express API in Singapore. The frontend forwards requests over Render’s private network, so the browser uses a single origin for the site, API, and staff session cookie. The API’s 1 GB persistent disk stores `/var/data/hikka.sqlite`. The frontend is on the Free plan and can sleep when idle. The private API and its disk are paid.

After a successful deploy, open the frontend URL shown in Render. The admin username is `admin`. Read the generated `ADMIN_PASSWORD` from the private API service’s Environment tab. The backend creates that login only when the database has no admin account. To rotate an existing password, set `ADMIN_PASSWORD` in the private API environment and run `npm run admin:create -- admin` from the service shell after redeploy. The shell command signs out existing sessions.

This setup starts with a fresh database. Keep a backup of your local database if it contains bookings you need to migrate. Before moving the public domain, verify a booking submission and admin sign-in on the Render URL. Add `hikkadivers.com` to the frontend service, follow Render’s DNS instructions, and set the frontend’s `PUBLIC_ORIGIN` to `https://hikkadivers.com`.

[Render Blueprint reference](https://render.com/docs/blueprint-spec) · [Persistent disks](https://render.com/docs/disks)
