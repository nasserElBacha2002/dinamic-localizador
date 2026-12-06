# Build context MUST be the repository root (`.`).
# frontend/src imports `../../../shared/*`; shared lives next to frontend/, not inside it.
# Example: docker build -f frontend/Dockerfile --target production .

FROM node:22-alpine AS build

WORKDIR /app

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
COPY shared/ /shared/

ARG VITE_API_URL
ARG VITE_GOOGLE_MAPS_API_KEY
ARG VITE_GOOGLE_MAPS_MAP_ID
ARG VITE_SYSTEM_LOGS_UI_ENABLED=true
ARG VITE_WHATSAPP_OBSERVABILITY_UI_ENABLED=true

ENV VITE_API_URL=${VITE_API_URL}
ENV VITE_GOOGLE_MAPS_API_KEY=${VITE_GOOGLE_MAPS_API_KEY}
ENV VITE_GOOGLE_MAPS_MAP_ID=${VITE_GOOGLE_MAPS_MAP_ID}
ENV VITE_SYSTEM_LOGS_UI_ENABLED=${VITE_SYSTEM_LOGS_UI_ENABLED}
ENV VITE_WHATSAPP_OBSERVABILITY_UI_ENABLED=${VITE_WHATSAPP_OBSERVABILITY_UI_ENABLED}

RUN npm run build

FROM nginx:1.27-alpine AS production

COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]