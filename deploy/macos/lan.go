// Cashloop's optional macOS HTTPS listener. Colima only publishes the app on
// loopback, so check the real client address here, before forwarding to Colima.
package main

import (
	"crypto/tls"
	"errors"
	"flag"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"time"
)

func address(device string, lan netip.Prefix) netip.Addr {
	iface, err := net.InterfaceByName(device)
	if err != nil || iface.Flags&net.FlagUp == 0 {
		return netip.Addr{}
	}
	addrs, err := iface.Addrs()
	if err != nil {
		return netip.Addr{}
	}
	for _, a := range addrs {
		prefix, err := netip.ParsePrefix(a.String())
		if err == nil && prefix.Masked() == lan {
			return prefix.Addr()
		}
	}
	return netip.Addr{}
}

func vpnClient(value string) (netip.Addr, error) {
	if value == "" {
		return netip.Addr{}, nil
	}
	ip, err := netip.ParseAddr(value)
	if err != nil || !ip.Is4() || !ip.IsPrivate() {
		return netip.Addr{}, errors.New("VPN client must be one private IPv4 address")
	}
	return ip, nil
}

func accessHandler(lan netip.Prefix, vpn netip.Addr, verifyHost func(string) error, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		client, err := netip.ParseAddrPort(r.RemoteAddr)
		if err != nil || (!lan.Contains(client.Addr()) && client.Addr() != vpn) {
			w.Header().Set("Cache-Control", "no-store")
			http.Error(w, "Cashloop ist für diese Netzwerkadresse nicht freigegeben. Prüfe die Verbindung zum Heimnetz oder die VPN-Freigabe.", http.StatusForbidden)
			return
		}
		// Localhost must remain local, even with a forged Host header.
		host, port, err := net.SplitHostPort(r.Host)
		if err != nil || port != "8787" || verifyHost(host) != nil || r.URL.IsAbs() || r.Method != "GET" && r.Method != "POST" {
			http.Error(w, "Ungültige Adresse oder Anfrage.", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func main() {
	device := flag.String("interface", "", "Mac network interface")
	network := flag.String("network", "", "Private IPv4 subnet of that interface")
	vpnAddress := flag.String("vpn-client", "", "Optional private IPv4 address of one VPN client")
	flag.Parse()
	vpn, err := vpnClient(*vpnAddress)
	if err != nil {
		log.Fatal(err)
	}
	lan, err := netip.ParsePrefix(*network)
	if err != nil || !lan.Addr().Is4() || !lan.Addr().IsPrivate() || lan.Bits() < 16 || lan.Masked() != lan {
		log.Fatal("Invalid LAN prefix")
	}
	ip := address(*device, lan)
	if !ip.IsValid() {
		log.Fatal("Home network unavailable")
	}
	pair, err := tls.LoadX509KeyPair("server.pem", "server.key")
	if err != nil {
		log.Fatal(err)
	}
	bind := net.JoinHostPort(ip.String(), "8787")
	listener, err := net.Listen("tcp4", bind)
	if err != nil {
		log.Fatal(err)
	}
	// Rebind after DHCP changes, and stop if this interface leaves the home subnet.
	go func() {
		for range time.Tick(15 * time.Second) {
			if address(*device, lan) != ip {
				listener.Close()
				return
			}
		}
	}()
	upstream := &httputil.ReverseProxy{
		Rewrite: func(p *httputil.ProxyRequest) {
			p.Out.URL.Scheme = "http"
			p.Out.URL.Host = "127.0.0.1:8787"
			p.Out.Host = p.In.Host
		},
		Transport: &http.Transport{MaxIdleConnsPerHost: 4, IdleConnTimeout: 60 * time.Second, ResponseHeaderTimeout: 135 * time.Second},
	}
	srv := http.Server{
		Handler:           accessHandler(lan, vpn, pair.Leaf.VerifyHostname, upstream),
		TLSConfig:         &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}},
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 90 * time.Second, WriteTimeout: 150 * time.Second, IdleTimeout: 60 * time.Second,
	}
	log.Fatal(srv.ServeTLS(listener, "", ""))
}
