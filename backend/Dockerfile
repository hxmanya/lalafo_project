# docker build -f backend/Dockerfile . (из корня репозитория)
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app
COPY backend/pom.xml backend/
COPY backend/src backend/src
COPY frontend frontend
RUN mvn -f backend/pom.xml -q -B package -DskipTests
FROM eclipse-temurin:17-jre
WORKDIR /app
COPY --from=build /app/backend/target/*.jar app.jar
USER 10001
EXPOSE 8080
CMD ["java", "-jar", "app.jar"]
