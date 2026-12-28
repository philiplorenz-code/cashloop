package main

import "testing"

func TestConfiguredDemo(t *testing.T) {
	c := setup(t)
	const password = "local-only-passphrase"
	if err := c.configureDemo(password); err != nil {
		t.Fatal(err)
	}
	c.call("/api/login", object{"name": "demo", "password": password}, 400)
	c.signup("owner", "", 200)
	if c.state()["admin"] != true {
		t.Fatal("the first regular user must be administrator")
	}
	c.call("/api/login", object{"name": "demo", "password": password}, 200)
	state := c.state()
	if state["name"] != "demo" || state["admin"] != false || len(state["bookings"].([]any)) != 0 {
		t.Fatal("expected a separate, non-admin account")
	}
	c.call("/api/access/invite", object{}, 403)
	c.signup("other", "", 400)
	if err := c.configureDemo("irrelevant-password"); err != nil {
		t.Fatal(err)
	}
	c.call("/api/login", object{"name": "demo", "password": password}, 200)
}

func TestDemoOnExistingInstance(t *testing.T) {
	c := setup(t)
	c.signup("owner", "", 200)
	if err := c.configureDemo("test-demo-passphrase"); err != nil {
		t.Fatal(err)
	}
	c.call("/api/login", object{"name": "demo", "password": "test-demo-passphrase"}, 200)
	if c.state()["admin"] != false {
		t.Fatal("demo must be a non-admin")
	}
}
