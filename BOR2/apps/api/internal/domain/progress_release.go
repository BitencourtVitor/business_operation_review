package domain

// Progress Release (SD-15, pedido da Amanda em 11/12/2026): quando um projeto
// fecha, cada sub que trabalhou nele assina uma release confirmando que recebeu
// tudo. O QuickBooks diz quem trabalhou em qual projeto e quanto ainda falta
// pagar; não diz quando o projeto fechou. Isso, a data prevista de fim e o
// envio e o retorno da release são lançados à mão.

// ReleaseSub é um sub num projeto: o que o QB mostra e o andamento da release.
type ReleaseSub struct {
	VendorID   string  `json:"vendorId"`
	VendorName string  `json:"vendorName"`
	Billed     float64 `json:"billed"`
	Open       float64 `json:"open"`    // saldo das bills ainda não pagas
	OpenPOs    int     `json:"openPOs"` // POs do sub neste projeto ainda abertos
	LastBill   string  `json:"lastBill"`
	SentOn     *string `json:"sentOn"`
	SignedOn   *string `json:"signedOn"`
}

// Paid diz se o QB já não deve nada a esse sub neste projeto.
func (s ReleaseSub) Paid() bool { return s.Open < 0.01 && s.OpenPOs == 0 }

type ReleaseProject struct {
	Company     string       `json:"company"`
	CustomerID  string       `json:"customerId"`
	Name        string       `json:"name"`
	LastBill    string       `json:"lastBill"`
	ExpectedEnd *string      `json:"expectedEnd"`
	ClosedOn    *string      `json:"closedOn"`
	Note        string       `json:"note"`
	Subs        []ReleaseSub `json:"subs"`
	Status      string       `json:"status"`
}

// Status do projeto, na ordem em que a Amanda age:
//
//	open               em andamento (sem previsão, ou previsão ainda não chegou)
//	check              passou da previsão e não foi marcado como fechado: ir ao QB conferir
//	awaiting_payment   fechado, mas algum sub ainda tem saldo ou PO aberto
//	send               fechado e tudo pago: mandar a release de quem ainda não recebeu
//	awaiting_signature todas enviadas, falta alguma voltar assinada
//	done               todas assinadas
const (
	ReleaseOpen              = "open"
	ReleaseCheck             = "check"
	ReleaseAwaitingPayment   = "awaiting_payment"
	ReleaseSend              = "send"
	ReleaseAwaitingSignature = "awaiting_signature"
	ReleaseDone              = "done"
)

func ReleaseStatus(p ReleaseProject, today string) string {
	if p.ClosedOn == nil {
		if p.ExpectedEnd != nil && *p.ExpectedEnd <= today {
			return ReleaseCheck
		}
		return ReleaseOpen
	}
	unpaid, unsent, unsigned := false, false, false
	for _, s := range p.Subs {
		switch {
		case s.SignedOn != nil:
		case s.SentOn != nil:
			unsigned = true
		case !s.Paid():
			unpaid = true
		default:
			unsent = true
		}
	}
	switch {
	case unsent:
		return ReleaseSend
	case unpaid:
		return ReleaseAwaitingPayment
	case unsigned:
		return ReleaseAwaitingSignature
	}
	return ReleaseDone
}
