FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN node scripts/build.mjs
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]
