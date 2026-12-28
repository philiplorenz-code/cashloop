#!/bin/sh
# Run from the project root. Only the exported .cer belongs on client devices.
set -eu
umask 077
hostname=$(scutil --get LocalHostName | tr '[:upper:]' '[:lower:]').local
ip=$(ipconfig getifaddr "${1:?Specify the LAN interface}")
dir="$HOME/Library/Application Support/Cashloop"
ca="$PWD/data/lan"
mkdir -p "$ca" "$dir"
if [ ! -e "$ca/root.key" ] && [ ! -e "$ca/root.pem" ]; then
  openssl req -new -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -noenc \
    -keyout "$ca/root.key" -out "$ca/root.pem" -days 1825 -sha256 \
    -subj "/CN=Cashloop Home CA" \
    -addext "basicConstraints=critical,CA:TRUE,pathlen:0" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    -addext "nameConstraints=critical,permitted;DNS:$hostname,permitted;IP:$ip/255.255.255.255"
fi
openssl x509 -in "$ca/root.pem" -outform DER -out "$ca/Cashloop-Home.cer"
tmp=$(mktemp -d "$dir/tls.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -noenc \
  -keyout "$tmp/server.key" -out "$tmp/server.csr" -subj "/CN=$hostname"
cat > "$tmp/ext" <<EOF
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=serverAuth
subjectAltName=DNS:$hostname,IP:$ip
subjectKeyIdentifier=hash
authorityKeyIdentifier=keyid,issuer
EOF
openssl x509 -req -in "$tmp/server.csr" -CA "$ca/root.pem" -CAkey "$ca/root.key" \
  -days 365 -sha256 -extfile "$tmp/ext" -out "$tmp/server.pem"
openssl verify -purpose sslserver -verify_hostname "$hostname" -CAfile "$ca/root.pem" "$tmp/server.pem"
openssl verify -purpose sslserver -verify_ip "$ip" -CAfile "$ca/root.pem" "$tmp/server.pem"
mv "$tmp/server.pem" "$dir/server.pem"
mv "$tmp/server.key" "$dir/server.key"
openssl x509 -in "$ca/root.pem" -noout -fingerprint -sha256
