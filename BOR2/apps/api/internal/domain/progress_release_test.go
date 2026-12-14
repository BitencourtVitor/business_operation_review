package domain

import "testing"

func TestReleaseStatus(t *testing.T) {
	s := func(v string) *string { return &v }
	paid := ReleaseSub{}
	owed := ReleaseSub{Open: 500}
	cases := []struct {
		name string
		p    ReleaseProject
		want string
	}{
		{"no dates", ReleaseProject{}, ReleaseOpen},
		{"before expected end", ReleaseProject{ExpectedEnd: s("2026-12-20")}, ReleaseOpen},
		{"past expected end", ReleaseProject{ExpectedEnd: s("2026-12-12")}, ReleaseCheck},
		{"closed, one owed", ReleaseProject{ClosedOn: s("2026-12-10"), Subs: []ReleaseSub{owed}}, ReleaseAwaitingPayment},
		{"closed, one paid not sent", ReleaseProject{ClosedOn: s("2026-12-10"), Subs: []ReleaseSub{owed, paid}}, ReleaseSend},
		{"closed, sent", ReleaseProject{ClosedOn: s("2026-12-10"), Subs: []ReleaseSub{{SentOn: s("2026-12-11")}}}, ReleaseAwaitingSignature},
		{"closed, signed", ReleaseProject{ClosedOn: s("2026-12-10"), Subs: []ReleaseSub{{SentOn: s("2026-12-11"), SignedOn: s("2026-12-12")}}}, ReleaseDone},
		{"open PO is not paid", ReleaseProject{ClosedOn: s("2026-12-10"), Subs: []ReleaseSub{{OpenPOs: 1}}}, ReleaseAwaitingPayment},
	}
	for _, c := range cases {
		if got := ReleaseStatus(c.p, "2026-12-12"); got != c.want {
			t.Errorf("%s: got %s want %s", c.name, got, c.want)
		}
	}
}
