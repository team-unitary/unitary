# Runs the agent itself in a container that talks to the host's Docker daemon.
# docker run -d --restart unless-stopped -v /var/run/docker.sock:/var/run/docker.sock \
#   -e UNITARY_API=... -e NODE_TOKEN=utn_... -e PUBLIC_HOST=<your public ip> unitary/node-agent
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends docker.io && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json tsconfig.json ./
COPY src ./src
CMD ["node", "src/agent.ts"]
