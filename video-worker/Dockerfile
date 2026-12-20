# NeXTScript video worker: Chromium (Playwright), ffmpeg and a local text-to-speech voice (Kokoro).
FROM mcr.microsoft.com/playwright:v1.63.0-noble

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3-pip curl \
 && rm -rf /var/lib/apt/lists/*
RUN pip3 install --no-cache-dir --break-system-packages kokoro-onnx==0.6.1 soundfile==0.14.0

# Voice model (about 350 MB), from the kokoro-onnx project's GitHub releases.
ENV KOKORO_DIR=/models
RUN mkdir -p /models \
 && curl -fsSL -o /models/kokoro-v1.0.onnx https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx \
 && curl -fsSL -o /models/voices-v1.0.bin https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev

ENV NODE_ENV=production PORT=8080
USER pwuser
EXPOSE 8080
CMD ["node", "server.mjs"]
