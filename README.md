# Board Game Hub

Plan a board game night with friends. Create a game night, share its invite link, and everyone
who opens the link can join with just a display name: no accounts. Players add the games they
would like to play, vote, and see the results; the game night page refreshes automatically.

## Stack and repository layout

| Part | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, TanStack Query, React Router |
| Backend | Java 21, Spring Boot 4.2 (Spring MVC, Spring Data JPA), Flyway, Actuator |
| Database | PostgreSQL 13 or newer |
| Production | One container: Spring Boot serves the API and the built frontend |

```
board-game-hub/
├── frontend/      # React app (see frontend/README.md for its scripts and layout)
├── backend/       # Spring Boot app, Maven wrapper (mvnw), Flyway migrations
├── Dockerfile     # production image: builds the frontend and backend into one jar
├── .dockerignore
├── .env.example   # template for local environment variables
└── README.md
```

Frontend scripts and source layout are documented in [`frontend/README.md`](frontend/README.md).

## Prerequisites

- **JDK 21.** Maven is not needed: `backend/mvnw` downloads the pinned Maven version.
- **Node.js 22.12 or newer** with npm. Development and the Docker build use Node 26.
- **PostgreSQL 13 or newer.** The schema uses `gen_random_uuid()`, built in since PostgreSQL 13.
  Development used PostgreSQL 17.

## Local development

### 1. Databases

Create two local databases that your PostgreSQL user owns, for example with `createdb`:

```sh
createdb boardgamehub_dev    # used when running the app
createdb boardgamehub_test   # used by the backend tests
```

The tables are created by Flyway when the app or the tests start (see
[Database and migrations](#database-and-migrations)), so the user needs permission to create tables.

### 2. Environment variables

```sh
cp .env.example .env
```

Fill in `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` in `.env`. Never commit `.env`; it is ignored by
Git.

**Spring Boot does not load `.env` automatically.** Export it into the shell (or your IDE's run
configuration) before starting the backend or its tests. The commands below do this in a subshell,
so the variables don't stay in your terminal:

```sh
(set -a; . ./.env; set +a; <command>)
```

### 3. Run the backend

From the repository root:

```sh
(set -a; . ./.env; set +a; cd backend && ./mvnw spring-boot:run)
```

The API runs on <http://localhost:8080>. On first start, Flyway creates the schema in
`boardgamehub_dev`.

### 4. Run the frontend

In a second terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open <http://localhost:5173>. The Vite dev server proxies `/api` requests to the backend on port
8080, so the browser talks to a single origin, just as in production.

## Tests

```sh
# Backend: needs the boardgamehub_test database and the exported .env
(set -a; . ./.env; set +a; cd backend && ./mvnw test)

# Frontend: no backend or database needed
cd frontend
npm test
npm run lint
```

Without the exported `.env`, the database-backed backend tests cannot connect and fail with errors
such as `role "${DB_USERNAME}" does not exist`. The backend tests use `TEST_DB_URL` if it is set,
otherwise `jdbc:postgresql://localhost:5432/boardgamehub_test`, with the same `DB_USERNAME` and
`DB_PASSWORD`.

## Configuration

The application reads only these environment variables:

| Variable | Local development | Production | Notes |
|---|---|---|---|
| `DB_URL` | required | **required** | JDBC URL, e.g. `jdbc:postgresql://host:5432/dbname`. Add any JDBC parameters your database provider requires (for example for TLS). There is no default, so the app does not start without it. |
| `DB_USERNAME` | required | **required** | Flyway migrates the schema with this same user, so it needs permission to create and alter tables. |
| `DB_PASSWORD` | required | **required** | A secret. |
| `PORT` | not needed | optional, usually set by the host | The port the app listens on. Default `8080`. |
| `SERVER_PORT` | optional (`.env.example` sets `8080`) | **do not set** | Overrides `PORT`; see below. |
| `TEST_DB_URL` | optional | not used | Tests only. Default `jdbc:postgresql://localhost:5432/boardgamehub_test`. |

**Port precedence:** `SERVER_PORT`, then `PORT`, then `8080`. A `SERVER_PORT` environment variable
always wins, so if it is set on a host that assigns `PORT`, the app listens on the wrong port and
the host cannot reach it. Never set `SERVER_PORT` in production.

**Secrets:** configure `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` as secrets or environment variables
in your hosting platform. Never bake them into the Docker image, and never commit them. The
`.dockerignore` is written to keep `.env` files out of the image build (not yet verified; see
[Production build (Docker)](#production-build-docker)).

The frontend needs no configuration: it calls the API with relative `/api/...` URLs, so it must be
served from the same origin as the backend, which the production container does.

## Database and migrations

- Migrations live in `backend/src/main/resources/db/migration` (currently `V1__init.sql`).
- **Flyway runs at every application startup.** It applies any pending migrations before the app
  starts serving requests, and Hibernate then only *validates* the schema (`ddl-auto: validate`);
  it never changes it.
- **The app does not start if the database is unreachable or a migration fails.** Allow for this
  in deployments: startup includes the migrations.

> **Never edit, rename or delete a migration that has already been applied to a shared or
> production database.** Flyway records a checksum for every applied migration. If the file
> changes, validation fails at the next startup and **the application refuses to start**.

- Every schema change is a **new** file with the next version number: `V2__describe_change.sql`,
  `V3__…`, and so on.
- There are no undo migrations. To reverse a change, write another forward migration.
- Back up the production database before deploying a release that contains new migrations.
- Locally, if you changed a migration that has never left your machine, you can drop and recreate
  `boardgamehub_dev` and `boardgamehub_test` instead.

## Production build (Docker)

> **⚠ Not yet verified.** The `Dockerfile` and `.dockerignore` have been written but **have not
> been built or run**: no container runtime was available. Treat the Docker commands below as
> untested until the outstanding checks at the end of this section have been run.

### Architecture

One container runs the Spring Boot jar, which serves:

- the built React app (`/`, and deep links such as `/g/{shareCode}` return `index.html`);
- the REST API under `/api/**`;
- the health endpoints under `/actuator/health`.

PostgreSQL is external, for example a managed database service; it is not part of the image.

The `Dockerfile` has three stages:

1. **Node 26**: `npm ci` and `npm run build` for the frontend.
2. **JDK 21**: copies the frontend build into the backend's static resources and runs
   `./mvnw -B -DskipTests package`.
3. **JRE 21 runtime**: only the jar, run as a non-root `app` user with
   `java -XX:MaxRAMPercentage=75 -jar /app/app.jar`.

**Tests are skipped inside the image build** because the backend tests need PostgreSQL. Run the
backend and frontend tests (see [Tests](#tests)) before building an image for deployment.

### Commands (not yet verified)

From the repository root:

```sh
docker build -t board-game-hub .

docker run --rm -p 8080:8080 \
  -e DB_URL=jdbc:postgresql://your-db-host:5432/your-db-name \
  -e DB_USERNAME=your-db-user \
  -e DB_PASSWORD=your-db-password \
  board-game-hub
```

- Without `PORT`, the app listens on 8080. A host that sets `PORT` changes that automatically.
- Inside a container, `localhost` in `DB_URL` means the container itself, not your machine. Use
  an address the container can reach.
- Do not pass the local `.env` to the container: it sets `SERVER_PORT`, and its `localhost`
  database URL would not work there.
- If you build on an ARM machine (such as Apple Silicon) for an `amd64` host, build with
  `docker build --platform linux/amd64 -t board-game-hub .`, or let the host build the image from
  the `Dockerfile`.

### Verification status

**Passed, outside Docker:** the same packaging the `Dockerfile` performs was built from a clean
`git archive` copy (`npm ci`, `npm run build`, frontend copied into
`backend/src/main/resources/static/`, `./mvnw -B -DskipTests package`). The resulting jar was run
with `PORT=18086` against a local development database. Verified:

- the app listened on `PORT`;
- `/` and `/g/{shareCode}` returned the React app;
- the JS and CSS assets and `/favicon.svg` loaded;
- a missing asset returned a 404 JSON error, not HTML;
- `/api` errors were JSON;
- `/actuator/health` and `/actuator/health/readiness` reported `UP`;
- SIGTERM triggered a graceful shutdown.

**Outstanding (needs a container runtime):**

- the image builds: all three stages, base images and BuildKit cache mounts;
- `.dockerignore` excludes `.env`, `.git`, `node_modules`, `dist`, `target` and other local files,
  and keeps everything the build needs;
- `npm ci` and the Maven wrapper work inside the Linux build images;
- the container runs as the non-root `app` user, and the image contains only the JRE and the jar;
- the container honours `PORT` and shuts down gracefully on `docker stop`;
- forwarded headers from a proxy produce `https` URLs for the public host;
- an `amd64` image builds when needed.

## Deployment checklist (any container host)

- [ ] Choose the **final production domain** before sharing any invite link (see
      [Sessions, invite links and limitations](#sessions-invite-links-and-limitations)).
- [ ] Create the PostgreSQL database and a user that may create and alter tables.
- [ ] Set `DB_URL`, `DB_USERNAME` and `DB_PASSWORD` as host secrets. Let the host set `PORT`. Do
      **not** set `SERVER_PORT`.
- [ ] Terminate HTTPS at the host's proxy or load balancer. The app trusts `X-Forwarded-*` headers
      only from internal proxy addresses (private, loopback, link-local and CGNAT ranges). If your
      host's proxy connects from other addresses, set `server.tomcat.remoteip.internal-proxies` to
      the ranges your host documents.
- [ ] Expose the app only through the host's proxy, never directly to the internet.
- [ ] Point the health check at `/actuator/health/readiness` (or `/actuator/health`), with a
      startup grace period long enough for migrations. If the host has a separate restart
      (liveness) check, use `/actuator/health/liveness`.
- [ ] Run the backend and frontend tests before each deployment, because the image build skips
      them.
- [ ] Back up the database before deploying new migrations.

## Health endpoints

| Endpoint | Meaning | Healthy | Unhealthy |
|---|---|---|---|
| `GET /actuator/health` | Overall: the application, including its database and disk indicators | `200` `{"groups":["liveness","readiness"],"status":"UP"}` | `503` `{"groups":["liveness","readiness"],"status":"DOWN"}` |
| `GET /actuator/health/readiness` | Can the app serve requests? **Includes the database.** Also unready during shutdown. | `200` `{"status":"UP"}` | `503` |
| `GET /actuator/health/liveness` | Is the process alive? **Ignores the database**, so a database outage does not cause restarts. | `200` `{"status":"UP"}` | `503` |

- **Health details are hidden.** The overall `/actuator/health` response contains only `groups` (the
  fixed names of the two probe groups) and `status`. The readiness and liveness responses contain
  only `status`. No response includes component names or details (database, disk, error
  messages), and component paths such as `/actuator/health/db` return `404`.
- **No other Actuator endpoints exist** (`env`, `beans`, `metrics`, …), and there is no
  `/actuator` links page.
- While the database is unreachable, a health request can take a while to answer, because it
  waits for a database connection to time out.

## Sessions, invite links and limitations

- **No accounts.** Creating or joining a game night gives the browser a participant token, stored
  in `localStorage`. The server stores only a hash of it.
- **Sessions are browser-local and cannot be recovered.** If a player switches browser or device,
  uses a private window, or clears site data, their session is gone. Nobody can restore it, not
  even the game night's creator. They can join again, but only under a **different display
  name**, because their old name stays taken in that game night. If the browser blocks storage,
  the session is kept in memory with a notice and is lost on reload.
- **Anyone with the invite link can join.** The share code in the link is the only access
  control, so share it only with the people you want to invite.
- **Invite links use the domain the app is served from** (`https://<your-domain>/g/<CODE>`), and
  browser storage is separate for every domain. If you change the production domain after sharing
  invitations:
  - existing links point at the old domain;
  - every participant's saved session stays behind on the old domain, so they would have to join
    again under new names.

  **Choose the final production domain before you share any invitations.**
