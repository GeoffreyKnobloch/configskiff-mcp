FROM node:22-alpine

WORKDIR /app
COPY package.json LICENSE README.md SECURITY.md server.json glama.json manifest.json ./
COPY bin ./bin
COPY src ./src
COPY example ./example

ENV NODE_ENV=production

ENTRYPOINT ["node", "/app/bin/handoff.mjs"]
CMD ["serve", "/app/example"]
