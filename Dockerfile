# syntax=docker/dockerfile:1

# ---- 1. Frontend: React/Vite production build -> /build/frontend/dist
FROM node:26-slim AS frontend
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY frontend/ ./
RUN npm run build

# ---- 2. Backend: Spring Boot jar with the frontend in classpath:/static
FROM eclipse-temurin:21-jdk AS backend
RUN apt-get update \
    && apt-get install -y --no-install-recommends unzip \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /build/backend
COPY backend/mvnw backend/pom.xml ./
COPY backend/.mvn/ .mvn/
COPY backend/src/ src/
COPY --from=frontend /build/frontend/dist/ src/main/resources/static/
# Tests need PostgreSQL; they run outside the image build.
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -DskipTests package \
    && cp target/board-game-hub-backend-*.jar /build/app.jar

# ---- 3. Runtime: JRE only, non-root
FROM eclipse-temurin:21-jre
RUN groupadd --system app && useradd --system --gid app --no-create-home app
WORKDIR /app
COPY --from=backend /build/app.jar app.jar
USER app
# Documentation only: the app listens on $PORT (set by the host), else 8080.
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
