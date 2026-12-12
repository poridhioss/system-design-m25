FROM node:22-alpine
# ffmpeg makes the sample video (Lab 2) and transcodes videos (Lab 3)
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY package.json .
RUN npm install --omit=dev
