FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /workly .

FROM alpine:3.23
RUN apk add --no-cache ca-certificates postgresql16-client
COPY --from=build /workly /usr/local/bin/workly
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["workly"]
