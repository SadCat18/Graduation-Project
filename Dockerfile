FROM maven:3.9.9-eclipse-temurin-17 AS builder
WORKDIR /workspace

COPY pom.xml mvnw mvnw.cmd ./
COPY .mvn .mvn
COPY src src

RUN mvn -s .mvn/settings.xml -B -DskipTests package

FROM eclipse-temurin:17-jre
WORKDIR /app

ARG VCS_REF=unknown
LABEL org.opencontainers.image.revision=$VCS_REF

RUN groupadd --system skatehub && useradd --system --gid skatehub --home-dir /app skatehub
COPY --from=builder /workspace/target/*.jar /app/app.jar
RUN chown -R skatehub:skatehub /app
USER skatehub

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "/app/app.jar"]
