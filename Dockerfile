# Recipe for the "app" container. Everything is installed here, not on your Mac.
FROM node:24-alpine

# Prisma needs OpenSSL, which this small image doesn't include.
RUN apk add --no-cache openssl

# A folder for the database file, owned by the safe "node" user.
RUN mkdir -p /data && chown node:node /data

# The project folder, also owned by "node", so later `npm install` and
# `prisma migrate` commands (run as "node") are allowed to write here.
WORKDIR /app
RUN chown node:node /app

# From here on, run as a normal user, not "root".
USER node

# Install the libraries first, so Docker can reuse this step when only code changes.
COPY --chown=node:node package*.json ./
RUN npm install

# Generate the Prisma client from the schema.
COPY --chown=node:node prisma ./prisma
RUN npx prisma generate

# Copy the rest of the project.
COPY --chown=node:node . .

EXPOSE 3000

# Apply any new migrations (like rails db:migrate), then start the app.
# It restarts by itself when a .ts file changes.
CMD ["sh", "-c", "npx prisma migrate deploy && npm run dev"]
