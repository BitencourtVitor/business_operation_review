package jobs

import "testing"

func TestStorageName(t *testing.T) {
	cases := []struct{ cliente, site, typ, unit, want string }{
		{"Toll Brothers", "Willis Brook at Lynnfield, MA", "Lot", "34", "Willis Brook Lot 34"},
		{"Toll Brothers", "The Pinehills Owls Nest at Plymouth, MA", "Lot", "113", "Owls Nest Lot 113"},
		{"Pulte Homes", "Chauncy Lake at Westborough, MA", "Building", "8", "Chauncy Lake Building 8"},
		{"Private", "22 Fern St, Natick, MA", "House", "22", "22 Fern St, Natick, MA"},
	}
	for _, c := range cases {
		if got := storageName(c.cliente, c.site, c.typ, c.unit); got != c.want {
			t.Errorf("storageName(%q) = %q, want %q", c.site, got, c.want)
		}
	}
	model := "m1"
	got := siblingModel([]storageProject{{Nome: "Willis Brook Lot 10", HouseModelID: &model}, {Nome: "Willis Brookside Lot 1"}}, "Willis Brook Lot 34")
	if got == nil || *got != "m1" {
		t.Errorf("siblingModel = %v, want m1", got)
	}
}
