# Zero-dependency TLS-capable relay for SIGNAL.
# Build from this directory:  docker build -t signal-relay .
# Run:                        docker run -p 8788:8788 signal-relay
FROM node:20-alpine

WORKDIR /app
COPY node-relay.mjs ./

ENV NODE_ENV=production
ENV PORT=8788
ENV RELAY_HOST=0.0.0.0
ENV BLOCK_PRIVATE_TARGETS=true

EXPOSE 8788

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8788)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "node-relay.mjs"]
