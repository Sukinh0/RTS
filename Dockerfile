FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Variáveis de build definidas no Coolify (a arte Tiny Swords nunca vai para o Git).
ARG TINY_SWORDS_ARCHIVE_URL
ARG TINY_SWORDS_ARCHIVE_TOKEN
ARG TINY_SWORDS_REQUIRED=1
ARG RTS_BASE_PATH=/
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
