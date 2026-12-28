package handler

import "testing"

func TestManagerReaches(t *testing.T) {
	cases := []struct {
		name   string
		target string
		roles  []string
		want   bool
	}{
		{"edita user", "x", []string{"user", "user"}, true},
		{"cria user", "", []string{"user"}, true},
		{"nao promove", "x", []string{"user", "manager"}, false},
		{"nao mexe em owner", "x", []string{"owner"}, false},
		{"nao mexe em si", "m", []string{"user"}, false},
	}
	for _, c := range cases {
		if got := managerReaches("m", c.target, c.roles...); got != c.want {
			t.Errorf("%s: got %v", c.name, got)
		}
	}
}
