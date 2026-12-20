# Hikka Divers backend

Express API for dive booking requests and the private staff inbox. The API stores bookings, staff accounts, and sessions in MongoDB. The website and staff screens are in [HikkaDivers-Frontend](https://github.com/Winsara-Ja/HikkaDivers-Frontend).

## Local development

Use Node.js 24. Copy `.env.example` to `.env` and set `MONGODB_URI` to a local MongoDB instance or your Atlas URI. `MONGODB_DB` defaults to `hikka_divers`.

```sh
npm ci
npm run admin:create -- admin
npm start
```

The API starts at `http://127.0.0.1:4175`, and the frontend host forwards requests to it. The admin creation command prints a generated password once. Enter it on the frontend’s `/admin` page. Run `TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test` against a local development instance. Tests create and drop their own databases.

## Render

When you are ready to deploy, create a [Render Blueprint](https://dashboard.render.com/blueprints) and select this repository’s `main` branch. Grant Render’s GitHub integration access to both Hikka Divers repositories. Review the services and estimated cost before applying the Blueprint. Enter the rotated Atlas URI in the API service’s `MONGODB_URI` secret. Grant its Atlas user read/write access to `hikka_divers` and add the backend service’s Render outbound IP ranges to the Atlas access list.

The Blueprint sets up two Free web services in Singapore. The frontend forwards API calls over HTTPS with a server-only gateway token, so the browser uses a single origin for the site, API, and staff session cookie. API endpoints check the gateway token before processing requests. Both services can sleep when idle. MongoDB Atlas stores the data across service restarts.

After a successful deploy, open the frontend URL shown in Render. The admin username is `admin`. Read the generated `ADMIN_PASSWORD` from the API service’s Environment tab. The backend creates that login only when the database has no admin account. To rotate an existing password, set `MONGODB_URI` and `ADMIN_PASSWORD` in a secure local environment, allowlist your local IP in Atlas and run `npm run admin:create -- admin` from the backend checkout. The shell command signs out existing sessions.

Run `npm run db:import-sqlite -- /path/to/hikka.sqlite` with the target `MONGODB_URI` in your private environment to import an existing SQLite database. The importer preserves booking IDs, can be rerun, and imports the existing staff account only if MongoDB has none. It leaves the SQLite file intact and skips old sessions. Before moving the public domain, verify a booking submission and admin sign-in on the Render URL. Add `hikkadivers.com` to the frontend service, follow Render’s DNS instructions, and set the frontend’s `PUBLIC_ORIGIN` to `https://hikkadivers.com`.

[Render Blueprint reference](https://render.com/docs/blueprint-spec) · [Render outbound IPs](https://render.com/docs/outbound-ip-addresses) · [Atlas connection guide](https://www.mongodb.com/docs/atlas/driver-connection/)
