# Yon Link relay (ADR-003). No dependencies beyond Bun itself.
FROM oven/bun:1.4-alpine
WORKDIR /app
# check.ts is the deploy smoke test (run from this image, never by the relay).
COPY relay.ts backup.ts check.ts ./
# Backup store (ADR-005) lives on a volume here; a new named volume copies this owner.
RUN mkdir /data && chown bun:bun /data && chmod 700 /data
USER bun
ENV PORT=8787
EXPOSE 8787
CMD ["bun", "run", "relay.ts"]
