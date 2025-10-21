# ====== build stage ======
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json ./tsconfig.json
COPY src ./src
RUN npm run build

# ====== run stage ======
FROM node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production
# Copy only what's needed to run
COPY package*.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
# Non-root user for safety
RUN adduser -D appuser && chown -R appuser /app
USER appuser
EXPOSE 3001
CMD ["node", "dist/index.js"]
