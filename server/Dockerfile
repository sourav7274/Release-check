FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json ./server/
COPY client/package.json ./client/
RUN npm ci --omit=dev --workspace server
COPY server ./server
ENV NODE_ENV=production
USER node
EXPOSE 3001
CMD ["npm", "start", "--workspace", "server"]
