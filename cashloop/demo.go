package main

import (
	"database/sql"
	"errors"
	"strings"
	"unicode/utf8"
)

const demoName = "demo"

// The demo is a regular user with its own ledger. A deployment can provision
// it without opening registration or resetting an existing profile.
func (a *app) configureDemo(password string) error {
	if !valid(password, 256) || utf8.RuneCountInString(password) < 12 || strings.TrimSpace(password) != password {
		return errors.New("CASHLOOP_DEMO_PASSWORD must contain 12–256 characters without outer whitespace")
	}
	var exists, initialized bool
	if err := a.db.QueryRow("select exists(select 1 from users where name=?), exists(select 1 from users where admin=1)", demoName).Scan(&exists, &initialized); err != nil {
		return err
	}
	if exists {
		return nil
	}
	hash, err := hashPassword(password)
	if err != nil {
		return err
	}
	a.demoHash = hash
	if !initialized {
		return nil
	}
	return a.write(func(tx *sql.Tx) error { return a.insertDemo(tx) })
}

func (a *app) insertDemo(tx *sql.Tx) error {
	if a.demoHash == "" {
		return nil
	}
	_, err := tx.Exec("insert into users(name,password,admin) values(?,?,0) on conflict(name) do nothing", demoName, a.demoHash)
	return err
}
