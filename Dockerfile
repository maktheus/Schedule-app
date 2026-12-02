FROM node:22-alpine
WORKDIR /app
COPY package.json server.js analysis.js ./
COPY public ./public
ENV PORT=3000 DB_FILE=/data/app.db
VOLUME /data
EXPOSE 3000
CMD ["node", "--no-warnings", "server.js"]
