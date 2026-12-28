FROM golang:1.26-bookworm AS build
WORKDIR /src
COPY cashloop/go.mod cashloop/go.sum ./
RUN go mod download
COPY cashloop/*.go cashloop/schema.sql cashloop/banks.tsv ./
COPY cashloop/static ./static
RUN CGO_ENABLED=1 go build -trimpath -ldflags="-s -w" -o /cashloop .

FROM debian:bookworm-slim AS runtime
ENV CASHLOOP_LISTEN=:8787 CASHLOOP_DATA=/data OMP_THREAD_LIMIT=1 MAGICK_THREAD_LIMIT=1 GOMEMLIMIT=128MiB GOMAXPROCS=2
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tzdata poppler-utils imagemagick tesseract-ocr-deu tesseract-ocr-eng tesseract-ocr && rm -rf /var/lib/apt/lists/* && mkdir /data && chown 10001:10001 /data
COPY --from=build /cashloop /usr/local/bin/cashloop
USER 10001:10001
EXPOSE 8787
HEALTHCHECK --interval=30s --start-period=5s CMD ["cashloop","health"]
ENTRYPOINT ["cashloop"]
