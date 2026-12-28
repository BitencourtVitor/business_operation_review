package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/bitencourtVitor/bor2-api/internal/config"
	"github.com/bitencourtVitor/bor2-api/internal/handler"
	"github.com/bitencourtVitor/bor2-api/internal/jobs"
	"github.com/bitencourtVitor/bor2-api/internal/middleware"
	"github.com/bitencourtVitor/bor2-api/internal/pipeline/quickbooks"
	"github.com/bitencourtVitor/bor2-api/internal/repository"
	"github.com/bitencourtVitor/bor2-api/internal/service"
	"github.com/bitencourtVitor/bor2-api/pkg/logger"
	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/recover"
	"github.com/gofiber/fiber/v2/middleware/requestid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		fmt.Fprintf(os.Stderr, "failed to load config: %v\n", err)
		os.Exit(1)
	}

	logger.Init(cfg.App.Env)

	// ── Database ──────────────────────────────────────────────────────────────
	db, err := pgxpool.New(context.Background(), cfg.Database.URL)
	if err != nil {
		logger.Error("failed to connect to database", "error", err)
		os.Exit(1)
	}
	defer db.Close()

	if err := db.Ping(context.Background()); err != nil {
		logger.Error("database ping failed", "error", err)
		os.Exit(1)
	}
	logger.Info("database connected")

	// ── Repositories ──────────────────────────────────────────────────────────
	userRepo := repository.NewPostgresUserRepository(db)
	sessionRepo := repository.NewPostgresSessionRepository(db)
	forecastRepo := repository.NewPostgresForecastRepository(db)
	accountingRepo := repository.NewPostgresAccountingRepository(db)
	subcontractorRepo := repository.NewPostgresSubcontractorRepository(db)
	permitRowRepo := repository.NewPostgresPermitRowRepository(db)
	maintenanceRepo := repository.NewPostgresMaintenanceContractRepository(db)
	teamPlannerRepo := repository.NewPostgresTeamPlannerRepository(db)
	monthlyExecutionRepo := repository.NewPostgresMonthlyExecutionRepository(db)
	workforceInsightsRepo := repository.NewPostgresWorkforceInsightsRepository(db)
	serviceRequestRepo := repository.NewPostgresServiceRequestRepository(db)
	timesheetRowRepo := repository.NewPostgresTimesheetRowRepository(db)
	employeeNameRepo := repository.NewPostgresEmployeeNameRepository(db)
	takeoffRepo := repository.NewPostgresTakeoffWorkRepository(db)
	destaqueRepo := repository.NewPostgresDestaqueRepository(db)
	oportunidadeRepo := repository.NewPostgresOportunidadeRepository(db)
	planoDeAcaoRepo := repository.NewPostgresPlanoDeAcaoRepository(db)
	receivableRepo := repository.NewPostgresReceivableRepository(db)
	payableRepo := repository.NewPostgresPayableRepository(db)
	notificationRepo := repository.NewPostgresNotificationRepository(db)
	auditLogRepo := repository.NewPostgresAuditLogRepository(db)
	qbCredsRepo := repository.NewPostgresQBCredentialsRepository(db)
	wexCatRepo := repository.NewPostgresWexCategorizationRepository(db)
	qbtimeTeamRepo := repository.NewPostgresQBTimeTeamRepository(db)
	qbtimeEmployeeTeamRepo := repository.NewPostgresQBTimeEmployeeTeamRepository(db)
	qbtimeExceptionsRepo := repository.NewPostgresQBTimeExceptionsRepository(db)
	qbtimePeriodCacheRepo := repository.NewPostgresQBTimePeriodCacheRepository(db)
	qbtimeUnpaidAddrRepo := repository.NewPostgresQBTimeUnpaidAddressRepository(db)
	qbtimeAbsenceRepo := repository.NewPostgresQBTimeAbsenceRepository(db)

	// ── Services ──────────────────────────────────────────────────────────────
	auditService := service.NewAuditService(auditLogRepo)
	authService := service.NewAuthService(userRepo, sessionRepo)
	forecastService := service.NewForecastService(forecastRepo)
	accountingService := service.NewAccountingService(accountingRepo)
	subcontractorService := service.NewSubcontractorService(subcontractorRepo)
	permitRowService := service.NewPermitRowService(permitRowRepo)
	maintenanceService := service.NewMaintenanceContractService(maintenanceRepo)
	teamPlannerService := service.NewTeamPlannerService(teamPlannerRepo)
	monthlyExecutionService := service.NewMonthlyExecutionService(monthlyExecutionRepo)
	workforceInsightsService := service.NewWorkforceInsightsService(workforceInsightsRepo)
	serviceRequestService := service.NewServiceRequestService(serviceRequestRepo)
	timesheetRowService := service.NewTimesheetRowService(timesheetRowRepo)
	employeeNameService := service.NewEmployeeNameService(employeeNameRepo)
	takeoffService := service.NewTakeoffWorkService(takeoffRepo)
	destaqueService := service.NewDestaqueService(destaqueRepo)
	oportunidadeService := service.NewOportunidadeService(oportunidadeRepo)
	planoDeAcaoService := service.NewPlanoDeAcaoService(planoDeAcaoRepo)
	receivableService := service.NewReceivableService(receivableRepo)
	payableService := service.NewPayableService(payableRepo)
	notificationService := service.NewNotificationService(notificationRepo)
	qbOAuthService := service.NewQBOAuthService(qbCredsRepo)
	wexCatService := service.NewWexCategorizationService(wexCatRepo)
	qbtimeTeamSvc := service.NewQBTimeTeamService(qbtimeTeamRepo)
	qbtimeEmployeeTeamSvc := service.NewQBTimeEmployeeTeamService(qbtimeEmployeeTeamRepo)
	whosWorkingSvc := service.NewWhosWorkingService(qbtimeExceptionsRepo, qbtimeTeamRepo, qbtimeEmployeeTeamRepo)
	qbtimeAbsenceSvc := service.NewQBTimeAbsenceService(qbtimeAbsenceRepo, notificationService)

	// ── Handlers ──────────────────────────────────────────────────────────────
	healthHandler := handler.NewHealthHandler()
	authHandler := handler.NewAuthHandler(authService, auditService)
	forecastHandler := handler.NewForecastHandler(forecastService, auditService)
	accountingHandler := handler.NewAccountingHandler(accountingService, auditService)
	subcontractorHandler := handler.NewSubcontractorHandler(subcontractorService, auditService)
	permitRowHandler := handler.NewPermitRowHandler(permitRowService, auditService)
	maintenanceHandler := handler.NewMaintenanceContractHandler(maintenanceService, auditService)
	teamPlannerHandler := handler.NewTeamPlannerHandler(teamPlannerService, auditService)
	monthlyExecutionHandler := handler.NewMonthlyExecutionHandler(monthlyExecutionService, auditService)
	workforceInsightsHandler := handler.NewWorkforceInsightsHandler(workforceInsightsService, auditService)
	serviceRequestHandler := handler.NewServiceRequestHandler(serviceRequestService, auditService)
	timesheetRowHandler := handler.NewTimesheetRowHandler(timesheetRowService)
	employeeNameHandler := handler.NewEmployeeNameHandler(employeeNameService, auditService)
	takeoffHandler := handler.NewTakeoffWorkHandler(takeoffService, auditService)
	destaqueHandler := handler.NewDestaqueHandler(destaqueService, auditService, authService, db)
	oportunidadeHandler := handler.NewOportunidadeHandler(oportunidadeService, auditService, authService, db)
	planoDeAcaoHandler := handler.NewPlanoDeAcaoHandler(planoDeAcaoService, auditService, authService, db)
	receivableHandler := handler.NewReceivableHandler(receivableService, auditService)
	payableHandler := handler.NewPayableHandler(payableService, auditService)
	notificationHandler := handler.NewNotificationHandler(notificationService, authService, db, auditService)
	timesheetUploadHandler := handler.NewTimesheetUploadHandler(db)
	ofiHandler := handler.NewOFIHandler(db)
	workforceHandler := handler.NewWorkforceHandler(db)
	workforceUploadRepo := repository.NewPostgresWorkforceUploadRepository(db)
	workforceUploadSvc := service.NewWorkforceUploadService(workforceUploadRepo)
	workforceUploadHandler := handler.NewWorkforceUploadHandler(workforceUploadSvc, auditService)
	workforceRuleRepo := repository.NewPostgresWorkforceAttributionRuleRepository(db)
	workforceRuleSvc := service.NewWorkforceAttributionRuleService(workforceRuleRepo)
	workforceRuleHandler := handler.NewWorkforceAttributionRuleHandler(workforceRuleSvc, auditService)
	qbtWfImportSvc := service.NewQBTimeWorkforceImportService(workforceUploadRepo)
	qbtWfImportHandler := handler.NewQBTimeWorkforceImportHandler(qbtWfImportSvc, auditService)
	inventoryHandler := handler.NewInventoryHandler(db)
	qbHandler := handler.NewQBHandler(qbOAuthService)
	wexCatHandler := handler.NewWexCategorizationHandler(wexCatService)
	qbtimeTeamHandler := handler.NewQBTimeTeamHandler(qbtimeTeamSvc, auditService)
	qbtimeEmployeeTeamHandler := handler.NewQBTimeEmployeeTeamHandler(qbtimeEmployeeTeamSvc, auditService)
	whosWorkingHandler := handler.NewWhosWorkingHandler(whosWorkingSvc, auditService)
	qbtimeAbsenceHandler := handler.NewQBTimeAbsenceHandler(qbtimeAbsenceSvc)
	weeklyReportSvc := service.NewWeeklyReportService()
	weeklyReportHandler := handler.NewWeeklyReportHandler(weeklyReportSvc)
	periodReportSvc := service.NewPeriodReportService(qbtimeTeamRepo, qbtimeEmployeeTeamRepo, qbtimePeriodCacheRepo, qbtimeUnpaidAddrRepo)
	periodReportHandler := handler.NewPeriodReportHandler(periodReportSvc)
	qbAccountingHandler := handler.NewQBAccountingHandler(db)
	budgetHandler := handler.NewBudgetHandler(db, periodReportSvc)
	budgetTaxonomyHandler := handler.NewBudgetTaxonomyHandler(db)
	// Shared transactional delivery is composed once and injected into every feature that sends mail.
	emailSender := service.NewGmailAPISenderFromEnv()
	// Settings manda a credencial provisória por e-mail no ato do cadastro, então
	// ele entra depois do remetente existir.
	settingsHandler := handler.NewSettingsHandler(db, auditService, emailSender)
	alertRecipients := service.NewAlertRecipientDirectory(db)
	emailTriggerService := service.NewEmailTriggerService(db)
	emailTriggersHandler := handler.NewEmailTriggersHandler(emailTriggerService, emailSender)
	workersCompReviewService := service.NewWorkersCompReviewService(db, emailSender, emailTriggerService)
	progressReleaseService := service.NewProgressReleaseService(repository.NewPostgresProgressReleaseRepository(db))
	progressReleaseHandler := handler.NewProgressReleaseHandler(progressReleaseService, auditService)
	subcontractorDocsHandler := handler.NewSubcontractorDocsHandler(db)
	workersCompReviewHandler := handler.NewWorkersCompReviewHandler(workersCompReviewService)
	qbtimeMappingHandler := handler.NewQBTimeMappingHandler(db)
	pcgContractNumberHandler := handler.NewPCGContractNumberHandler(db)
	pcgProjectsHandler := handler.NewPCGProjectsHandler(db)
	pcgBidFormHandler := handler.NewPCGBidFormHandler(db)
	hvacStagesHandler := handler.NewHVACStagesHandler(db)
	hvacPrepHandler := handler.NewHVACPrepHandler(db)
	hvacPurchasesHandler := handler.NewHVACPurchasesHandler(db)
	catalogHandler := handler.NewForecastCatalogHandler(db, auditService)
	buildingsHandler := handler.NewBuildingsHandler(db, auditService)
	aiSQLLLM := service.NewOpenRouterClient(cfg.AI.OpenRouterKey, cfg.AI.SQLModel)
	aiAnalystLLM := service.NewOpenRouterClient(cfg.AI.OpenRouterKey, cfg.AI.AnalystModel)
	// Aria must query through the read-only aria_ro role so RLS enforces company
	// isolation. Falling back to the main (superuser) pool would BYPASS RLS, so we
	// only allow that in development. In production a missing URL disables querying.
	var ariaSQL *service.AriaSQL
	ariaDBURL := cfg.AI.ReadOnlyDBURL
	if ariaDBURL == "" && cfg.App.Env != "production" {
		ariaDBURL = cfg.Database.URL
		logger.Error("ARIA_READONLY_DATABASE_URL not set — dev fallback to main DB")
	}
	if ariaDBURL != "" {
		ariaPool, err := pgxpool.New(context.Background(), ariaDBURL)
		if err != nil {
			logger.Error("failed to connect aria read-only pool", "error", err)
			os.Exit(1)
		}
		defer ariaPool.Close()
		ariaSQL = service.NewAriaSQL(ariaPool)
	} else {
		logger.Error("Aria SQL disabled — set ARIA_READONLY_DATABASE_URL to enable (required in production for RLS isolation)")
	}
	service.ValidateSchema(context.Background(), db)
	ariaDict, err := service.BuildDataDictionary(context.Background(), db)
	if err != nil {
		logger.Error("failed to build aria data dictionary", "error", err)
	}
	aiService := service.NewAIService(db, aiSQLLLM, aiAnalystLLM, ariaSQL, ariaDict)
	go aiService.WarmPrimers(context.Background(), "framing", "hvac", "pcg")
	aiChatHandler := handler.NewAIChatHandler(aiService, authService)

	// ── Fiber App ─────────────────────────────────────────────────────────────
	app := fiber.New(fiber.Config{
		AppName:      "BOR2 API v1.0.0",
		BodyLimit:    10 * 1024 * 1024, // 10MB for CSV uploads
		ErrorHandler: errorHandler,
	})

	app.Use(recover.New())
	app.Use(requestid.New())
	app.Use(middleware.CORS(cfg.App.AllowedOrigins))

	// ── Routes ────────────────────────────────────────────────────────────────
	app.Get("/", func(c *fiber.Ctx) error {
		return c.JSON(fiber.Map{"status": "ok", "service": "bor2-api", "version": "1.0.0"})
	})
	app.Get("/health", healthHandler.Health)

	v1 := app.Group("/api/v1")
	// Every state-changing request under /api/v1 is audited from here, including
	// routes written after this line. Auditing used to be a manual call inside
	// each handler and only half of them made it.
	v1.Use(middleware.Audit(auditService))

	// Auth
	auth := v1.Group("/auth")
	auth.Post("/login", authHandler.Login)
	auth.Post("/forgot-password", authHandler.ForgotPassword)
	auth.Post("/logout", middleware.RequireAuth(), authHandler.Logout)
	auth.Get("/me", middleware.RequireAuth(), authHandler.Me)
	auth.Post("/change-password", middleware.RequireAuth(), authHandler.ChangePassword)

	// ── Cron-guarded routes (X-Cron-Secret or admin session; NO user session) ────
	// Registered BEFORE the RequireAuth group below so the positional auth
	// middleware never enters their chain — the scheduler calls these with only the
	// cron secret and no Bearer token. (Registering them after RequireAuth tainted
	// the response with a 401 even though the handler ran.)
	qbTriggerSyncer := quickbooks.NewSyncer(db)
	qbTriggerSandbox := cfg.App.Env != "production"
	v1.Post("/qbtime/period-report/sync", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), periodReportHandler.Sync)
	v1.Post("/qbtime/workforce-import", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), qbtWfImportHandler.Import)
	v1.Post("/qbtime/employee-teams/sync", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), qbtimeEmployeeTeamHandler.Sync)
	v1.Post("/qbtime/absences/detect", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), qbtimeAbsenceHandler.Detect)
	v1.Post("/ofi/calculate", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), ofiHandler.Calculate)
	v1.Post("/qb/sync", middleware.RequireCronOrAdmin(cfg.App.CronSecret, authService), func(c *fiber.Ctx) error {
		go func() {
			ctx := context.Background()
			var clients []*quickbooks.Client
			for _, company := range quickbooks.AllCompanies {
				at, rt, realm, cid, csec, err := qbOAuthService.SyncClientConfig(ctx, string(company))
				if err != nil {
					logger.Error("qb sync trigger: token unavailable", "company", company, "error", err)
					continue
				}
				clients = append(clients, quickbooks.NewClient(company, quickbooks.CompanyConfig{
					RealmID: realm, AccessToken: at,
					RefreshToken: rt, ClientID: cid, ClientSecret: csec,
				}, qbTriggerSandbox).WithRefresher(qbOAuthService))
			}
			if len(clients) == 0 {
				logger.Error("qb sync trigger: no companies with valid tokens")
				return
			}
			logger.Info("qb sync trigger: starting", "companies", len(clients))
			qbTriggerSyncer.SyncAll(ctx, clients)
			qbTriggerSyncer.ReconcileDeletions(ctx, clients, quickbooks.ReconcileEntities)
			logger.Info("qb sync trigger: done")
		}()
		return c.JSON(fiber.Map{"status": "sync started"})
	})

	// QuickBooks OAuth (dev/admin — no auth middleware on callback so QB can redirect;
	// /token uses a service secret for machine-to-machine calls like AutoAccounting).
	// Registered before the catch-all RequireAuth below so /token and /seed aren't
	// blocked by user-session auth they were never meant to require.
	qb := v1.Group("/qb")
	qb.Get("/auth", middleware.RequireAuth(), qbHandler.Auth)
	qb.Get("/callback", qbHandler.Callback)
	qb.Post("/refresh", middleware.RequireAuth(), qbHandler.Refresh)
	qb.Get("/token", middleware.RequireServiceSecret(cfg.App.AutoAccountingServiceSecret), qbHandler.Token)
	qb.Post("/seed", qbHandler.Seed) // internal bootstrap — no user session needed

	// Protected routes
	//
	// RequireAuthFull, e não RequireAuth: a primeira resolve a sessão e põe
	// userID/userName/userRole nos locals, que é de onde a auditoria e o
	// histórico de observação tiram o autor. Com RequireAuth o grupo inteiro
	// gravava alteração sem dono — 3.875 registros de forecast, um só com nome.
	//
	// Ela também fecha um buraco: RequireAuth só conferia que existia um Bearer
	// qualquer no cabeçalho, sem validá-lo. Endpoint de máquina (cron, service
	// secret, callback do QB) não passa por aqui — mora em v1, acima do grupo.
	// Formulário de cotação do PCG aberto por link, sem login: o link vai por
	// WhatsApp para quem não tem conta no BOR. Registrado aqui, acima do grupo,
	// pelo mesmo motivo das rotas de máquina. Só ler e enviar uma vez, nada
	// mais: criar, desligar e apagar ficam no grupo protegido abaixo.
	v1.Get("/pcg/public-forms/:id", pcgBidFormHandler.Public)
	v1.Post("/pcg/public-forms/:id", pcgBidFormHandler.Submit)

	// Aviso do BuilderLog quando muda o status de uma obra (F-44). Sem login:
	// quem autentica é a assinatura HMAC com o segredo do webhook.
	v1.Post("/webhooks/builderlog", handler.BuilderLogWebhook(os.Getenv("BUILDERLOG_WEBHOOK_SECRET"),
		func(ctx context.Context, company, community, number, status string) error {
			return jobs.ApplyBuilderLogStatus(ctx, db, company, community, number, status)
		}))

	// Aviso do Premium Machines (MA-1): qualquer mudança lá antecipa o sync.
	v1.Post("/webhooks/machines", handler.MachinesWebhook(os.Getenv("MACHINES_WEBHOOK_SECRET"),
		func(ctx context.Context) error { return jobs.SyncMachines(ctx, db, os.Getenv("MACHINES_API_TOKEN")) }))

	api := v1.Group("", middleware.RequireAuthFull(authService))

	// Clients & Job Sites catalog — registered BEFORE forecast /:id to avoid wildcard capture
	clientsHandler := handler.NewForecastClientsHandler(db, auditService)
	clients := api.Group("/forecast/clients")
	clients.Get("", clientsHandler.ListClients)
	clients.Post("", clientsHandler.AddClient)
	clients.Patch("/:id", clientsHandler.UpdateClient)
	clients.Delete("/:id", clientsHandler.DeleteClient)

	jobSites := api.Group("/forecast/job-sites")
	jobSites.Get("", clientsHandler.ListJobSites)
	jobSites.Post("", clientsHandler.AddJobSite)
	jobSites.Patch("/:id", clientsHandler.UpdateJobSite)
	jobSites.Delete("/:id", clientsHandler.DeleteJobSite)

	hvacJobsitesHandler := handler.NewHVACJobsitesHandler(db, auditService)
	api.Get("/forecast/hvac-jobsites", hvacJobsitesHandler.List)
	api.Put("/forecast/hvac-jobsites", hvacJobsitesHandler.Save)

	// Forecast Catalog (C_ tables) — registered BEFORE forecast /:id for same reason
	catalog := api.Group("/forecast/catalog")
	catalog.Get("/:table", catalogHandler.List)
	catalog.Post("/:table", catalogHandler.Add)
	catalog.Delete("/:table/:id", catalogHandler.Delete)
	catalog.Patch("/contract-steps/reorder", catalogHandler.Reorder)
	catalog.Patch("/:table/:id", catalogHandler.Update)

	// Forecast
	forecast := api.Group("/forecast")
	forecast.Get("/", forecastHandler.List)
	forecast.Post("/", forecastHandler.Create)
	forecast.Patch("/fieldwire/:fwid", forecastHandler.ToggleFieldwire)
	forecast.Patch("/builderlog/:blid", forecastHandler.ToggleBuilderLog)
	forecast.Patch("/machine/:mid", forecastHandler.ToggleMachine)
	forecast.Patch("/machine/:mid/unit", forecastHandler.UpdateMachineUnit)
	forecast.Patch("/contract/:stepid", forecastHandler.ToggleContractStep)
	forecast.Post("/contract", forecastHandler.CreateContractStep)
	forecast.Delete("/contract/team", forecastHandler.DeleteContractTeam)
	forecast.Post("/contract/team", forecastHandler.AddContractTeam)
	// Antes do PUT genérico só por clareza de leitura; o caminho tem dois
	// segmentos, então não disputa com "/:id".
	// Antes de "/:id" para o caminho fixo não ser comido pelo curinga.
	forecast.Get("/hvac-actuals", hvacStagesHandler.ListActuals)
	forecast.Patch("/:id/hvac-stages", hvacStagesHandler.Update)
	forecast.Patch("/:id/prep", middleware.RequirePermission(db, "forecast_hvac", "write"), hvacPrepHandler.Update)
	forecast.Post("/:id/purchases", middleware.RequirePermission(db, "forecast_hvac", "write"), hvacPurchasesHandler.Create)
	forecast.Put("/purchases/:pid", middleware.RequirePermission(db, "forecast_hvac", "write"), hvacPurchasesHandler.Update)
	forecast.Delete("/purchases/:pid", middleware.RequirePermission(db, "forecast_hvac", "write"), hvacPurchasesHandler.Delete)
	forecast.Put("/:id/hvac-actuals/:stage", hvacStagesHandler.SetActual)
	forecast.Put("/:id/hvac-purchase/:stage", hvacStagesHandler.SetPurchase)
	forecast.Put("/:id", forecastHandler.Update)
	forecast.Delete("/:id", forecastHandler.Delete)
	forecast.Get("/:id", forecastHandler.Get)
	forecast.Get("/:id/obs", forecastHandler.ListObs)
	forecast.Post("/:id/obs", forecastHandler.AddObs)
	forecast.Patch("/:id/obs/:obsId", forecastHandler.EditObs)
	forecast.Delete("/:id/obs/:obsId", forecastHandler.RemoveObs)
	forecast.Get("/:id/date-history", forecastHandler.ListDateHistory)

	// Accounting
	accounting := api.Group("/accounting")
	accounting.Get("/", accountingHandler.List)
	accounting.Get("/summary", accountingHandler.Summary)
	accounting.Get("/:id", accountingHandler.Get)
	accounting.Post("/", accountingHandler.Create)
	accounting.Put("/:id", accountingHandler.Update)
	accounting.Delete("/:id", accountingHandler.Delete)

	// Subcontractors
	subs := api.Group("/subcontractors")
	subs.Get("/", subcontractorHandler.List)
	subs.Get("/:id", subcontractorHandler.Get)
	subs.Post("/", subcontractorHandler.Create)
	subs.Patch("/:id/status", subcontractorHandler.UpdateStatus)

	// QBTime Teams
	qbtimeTeams := api.Group("/qbtime/teams")
	qbtimeTeams.Get("/", qbtimeTeamHandler.List)
	qbtimeTeams.Post("/", middleware.RequirePermission(db, "settings_teams", "write"), qbtimeTeamHandler.Create)
	qbtimeTeams.Patch("/:id", middleware.RequirePermission(db, "settings_teams", "write"), qbtimeTeamHandler.Update)
	qbtimeTeams.Delete("/:id", middleware.RequirePermission(db, "settings_teams", "write"), qbtimeTeamHandler.Delete)

	// QBTime Employee Teams (synced from QB Time Groups, with manual override)
	qbtimeEmployeeTeams := api.Group("/qbtime/employee-teams")
	qbtimeEmployeeTeams.Get("/", qbtimeEmployeeTeamHandler.List)
	// Full auth (resolves userName) so the audit log and "overridden by" record who acted.
	qbtimeEmployeeTeams.Patch("/:id/override", middleware.RequirePermission(db, "settings_teams", "write"), qbtimeEmployeeTeamHandler.SetOverride)
	qbtimeEmployeeTeams.Delete("/:id/override", middleware.RequirePermission(db, "settings_teams", "write"), qbtimeEmployeeTeamHandler.ClearOverride)
	// (POST /qbtime/employee-teams/sync is cron-guarded, registered above before RequireAuth.)

	// QBTime Who's Working
	api.Get("/qbtime/whos-working", whosWorkingHandler.Get)

	// ── QB Time Absences ──────────────────────────────────────────────────────
	api.Get("/qbtime/absences", qbtimeAbsenceHandler.Get)
	api.Get("/qbtime/absences/attendance", qbtimeAbsenceHandler.Attendance)
	// (POST /qbtime/absences/detect is cron-guarded, registered above before RequireAuth.)

	// QBTime Weekly Report
	api.Get("/qbtime/weekly-report", weeklyReportHandler.Get)

	// QBTime Period Report
	api.Get("/qbtime/period-report/periods", periodReportHandler.GetPeriods)
	api.Get("/qbtime/period-report/intervals", periodReportHandler.GetIntervals)
	api.Get("/qbtime/period-report/accounting", periodReportHandler.GetAccounting)
	api.Get("/qbtime/period-report/addresses", periodReportHandler.ListAddresses)
	api.Post("/qbtime/period-report/unpaid-addresses", periodReportHandler.SetUnpaidAddress)
	api.Post("/qbtime/period-report/refresh", periodReportHandler.Refresh)
	// (period-report/sync, workforce-import, qb/sync are cron-guarded and
	// registered above, before the RequireAuth group.)

	// QBTime Exceptions
	qbtimeExceptions := api.Group("/qbtime/exceptions")
	qbtimeExceptions.Get("/", whosWorkingHandler.ListExceptions)
	qbtimeExceptions.Post("/", whosWorkingHandler.UpsertException)
	qbtimeExceptions.Delete("/:id", whosWorkingHandler.DeleteException)

	// WEX Categorization
	wexNorm := api.Group("/wex/normalization")
	wexNorm.Get("/", wexCatHandler.ListNorm)
	wexNorm.Post("/", wexCatHandler.UpsertNorm)
	wexNorm.Put("/:id", wexCatHandler.UpdateNorm)
	wexNorm.Delete("/:id", wexCatHandler.DeleteNorm)

	wexReports := api.Group("/wex/reports")
	wexReports.Get("/", wexCatHandler.ListReports)
	wexReports.Post("/", wexCatHandler.CreateReport)
	wexReports.Get("/:id", wexCatHandler.GetReport)
	wexReports.Patch("/:id", wexCatHandler.PatchReport)
	wexReports.Delete("/:id", wexCatHandler.DeleteReport)

	wexIgnored := api.Group("/wex/ignored-addresses")
	wexIgnored.Get("/", wexCatHandler.ListIgnoredAddresses)
	wexIgnored.Post("/", wexCatHandler.UpsertIgnoredAddress)
	wexIgnored.Delete("/:id", wexCatHandler.DeleteIgnoredAddress)

	// Permits
	permits := api.Group("/permits")
	permits.Get("/", permitRowHandler.List)
	permits.Get("/:id", permitRowHandler.Get)
	permits.Put("/link/:projectId", permitRowHandler.Link)
	permits.Post("/", permitRowHandler.Create)
	permits.Put("/:id", permitRowHandler.Update)
	permits.Delete("/:id", permitRowHandler.Delete)

	// HVAC maintenance contracts: page restricted by its own key, read and write.
	maintenance := api.Group("/hvac-maintenance")
	maintenance.Get("/", middleware.RequirePermission(db, "hvac_maintenance", "read"), maintenanceHandler.List)
	maintenance.Get("/invoices", middleware.RequirePermission(db, "hvac_maintenance", "read"), maintenanceHandler.SearchInvoices)
	maintenance.Post("/", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.Create)
	maintenance.Put("/:id", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.Update)
	maintenance.Delete("/:id", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.Delete)
	maintenance.Get("/:id/comments", middleware.RequirePermission(db, "hvac_maintenance", "read"), maintenanceHandler.ListComments)
	maintenance.Post("/:id/comments", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.AddComment)
	maintenance.Put("/:id/comments/:cid", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.UpdateComment)
	maintenance.Delete("/:id/comments/:cid", middleware.RequirePermission(db, "hvac_maintenance", "write"), maintenanceHandler.DeleteComment)

	// Team Planner (EQ-1): a chave abre a página; quem vê e mexe em quê é regra
	// do serviço, pelo papel na equipe.
	team := api.Group("/team-planner", middleware.RequirePermission(db, "team_planner", "read"))
	team.Get("/board", teamPlannerHandler.Board)
	team.Post("/tasks", teamPlannerHandler.SaveTask)
	team.Put("/tasks/:id", teamPlannerHandler.SaveTask)
	team.Delete("/tasks/:id", teamPlannerHandler.DeleteTask)
	team.Post("/routines", teamPlannerHandler.SaveRoutine)
	team.Put("/routines/:id", teamPlannerHandler.SaveRoutine)
	team.Delete("/routines/:id", teamPlannerHandler.DeleteRoutine)
	team.Put("/routines/:id/done", teamPlannerHandler.SetRoutineDone)
	team.Put("/members/:userId", teamPlannerHandler.SetMember)
	team.Get("/tasks/:id/comments", teamPlannerHandler.Comments)
	team.Post("/tasks/:id/comments", teamPlannerHandler.AddComment)
	team.Get("/routines/:id/occurrences/:date/comments", teamPlannerHandler.Comments)
	team.Post("/routines/:id/occurrences/:date/comments", teamPlannerHandler.AddComment)
	team.Put("/comments/:cid", teamPlannerHandler.UpdateComment)
	team.Delete("/comments/:cid", teamPlannerHandler.DeleteComment)
	team.Get("/people", teamPlannerHandler.People)
	team.Put("/members/:userId/access", teamPlannerHandler.SetAccess)
	team.Get("/absences", teamPlannerHandler.Absences)
	team.Post("/absences", teamPlannerHandler.AddAbsence)
	team.Delete("/absences/:id", teamPlannerHandler.DeleteAbsence)

	// Service Requests
	serviceRequests := api.Group("/service-requests")
	serviceRequests.Get("/", serviceRequestHandler.List)
	serviceRequests.Get("/:id", serviceRequestHandler.Get)
	serviceRequests.Post("/sync-sheet", serviceRequestHandler.SyncFromSheet)
	serviceRequests.Post("/", serviceRequestHandler.Create)
	serviceRequests.Put("/:id", serviceRequestHandler.Update)
	serviceRequests.Delete("/:id", serviceRequestHandler.Delete)

	// Timesheets
	timesheets := api.Group("/timesheets")
	timesheets.Get("/", timesheetRowHandler.List)
	timesheets.Get("/:id", timesheetRowHandler.Get)
	timesheets.Post("/", timesheetRowHandler.Create)
	timesheets.Put("/:id", timesheetRowHandler.Update)
	timesheets.Delete("/:id", timesheetRowHandler.Delete)
	timesheets.Post("/upload-csv", timesheetUploadHandler.UploadCSV)

	// OFI — read/write under standard auth; calculate under cron-or-admin guard
	ofi := api.Group("/ofi")
	ofi.Get("/", ofiHandler.List)
	ofi.Get("/monthly-execution", ofiHandler.ListExecution)
	ofi.Patch("/monthly-execution/:id", ofiHandler.UpdateExecutionReason)
	// (/ofi/calculate is cron-guarded and registered above, before RequireAuth.)

	// Monthly Execution: metas por checkpoint, fim real e pontos de melhoria.
	me := api.Group("/monthly-execution")
	meRead := middleware.RequirePermission(db, "monthly_execution", "read")
	meWrite := middleware.RequirePermission(db, "monthly_execution", "write")
	me.Get("/goals", meRead, monthlyExecutionHandler.Groups)
	me.Put("/goals", meWrite, monthlyExecutionHandler.SaveGroups)
	me.Get("/finished", meRead, monthlyExecutionHandler.Finished)
	me.Get("/started", meRead, monthlyExecutionHandler.Started)
	me.Get("/points", meRead, monthlyExecutionHandler.Points)
	me.Post("/points", meWrite, monthlyExecutionHandler.CreatePoint)
	me.Patch("/points/:id", meWrite, monthlyExecutionHandler.UpdatePoint)
	me.Delete("/points/:id", meWrite, monthlyExecutionHandler.DeletePoint)
	me.Post("/points/:id/replies", meWrite, monthlyExecutionHandler.AddReply)

	// Workforce Productivity nova (WF-19): lê das views do dado bruto do QB Time.
	wi := api.Group("/workforce-insights")
	wiRead := middleware.RequirePermission(db, "workforce", "read")
	wi.Get("/overview", wiRead, workforceInsightsHandler.Overview)
	wi.Get("/buildings", wiRead, workforceInsightsHandler.Buildings)
	wi.Get("/settings", wiRead, workforceInsightsHandler.Settings)
	wi.Put("/settings", middleware.RequirePermission(db, "workforce", "write"), workforceInsightsHandler.SaveSettings)
	wi.Get("/employee-weeks", wiRead, workforceInsightsHandler.EmployeeWeeks)
	wi.Put("/overtime-notes", middleware.RequirePermission(db, "workforce", "write"), workforceInsightsHandler.SaveOvertimeNote)

	// Workforce Productivity
	workforce := api.Group("/workforce")
	workforce.Get("/", workforceHandler.List)
	workforce.Get("/uploads", workforceUploadHandler.List)
	workforce.Post("/uploads", workforceUploadHandler.Upload)
	workforce.Delete("/uploads/:id", workforceUploadHandler.Delete)
	workforce.Get("/rules", workforceRuleHandler.List)
	workforce.Post("/rules", workforceRuleHandler.Create)
	workforce.Put("/rules/:id", workforceRuleHandler.Update)
	workforce.Delete("/rules/:id", workforceRuleHandler.Delete)

	// Employee Names
	employees := api.Group("/employees")
	employees.Get("/", employeeNameHandler.List)
	employees.Get("/:id", employeeNameHandler.Get)
	employees.Post("/", employeeNameHandler.Create)
	employees.Put("/:id", employeeNameHandler.Update)
	employees.Delete("/:id", employeeNameHandler.Delete)

	// Takeoff Works
	takeoffs := api.Group("/takeoffs")
	takeoffs.Get("/", takeoffHandler.List)
	takeoffs.Get("/:id", takeoffHandler.Get)
	takeoffs.Post("/", takeoffHandler.Create)
	takeoffs.Put("/:id", takeoffHandler.Update)
	takeoffs.Delete("/:id", takeoffHandler.Delete)

	// Destaques (Highlights)
	destaques := api.Group("/destaques")
	destaques.Get("/", destaqueHandler.List)
	destaques.Get("/:id", destaqueHandler.Get)
	destaques.Post("/", destaqueHandler.Create)
	destaques.Put("/:id", destaqueHandler.Update)
	destaques.Delete("/:id", destaqueHandler.Delete)

	// Oportunidades (Opportunities)
	oportunidades := api.Group("/oportunidades")
	oportunidades.Get("/", oportunidadeHandler.List)
	oportunidades.Get("/:id", oportunidadeHandler.Get)
	oportunidades.Post("/", oportunidadeHandler.Create)
	oportunidades.Put("/:id", oportunidadeHandler.Update)
	oportunidades.Delete("/:id", oportunidadeHandler.Delete)

	// Planos de Acao (Action Plans)
	planos := api.Group("/planos-de-acao")
	planos.Get("/", planoDeAcaoHandler.List)
	planos.Get("/:id", planoDeAcaoHandler.Get)
	planos.Post("/", planoDeAcaoHandler.Create)
	planos.Put("/:id", planoDeAcaoHandler.Update)
	planos.Delete("/:id", planoDeAcaoHandler.Delete)

	// Receivables
	receivables := api.Group("/receivables")
	receivables.Get("/", receivableHandler.List)
	receivables.Get("/:id", receivableHandler.Get)
	receivables.Post("/", receivableHandler.Create)
	receivables.Put("/:id", receivableHandler.Update)
	receivables.Delete("/:id", receivableHandler.Delete)

	// Payables
	payables := api.Group("/payables")
	payables.Get("/", payableHandler.List)
	payables.Get("/:id", payableHandler.Get)
	payables.Post("/", payableHandler.Create)
	payables.Put("/:id", payableHandler.Update)
	payables.Delete("/:id", payableHandler.Delete)

	// Notifications
	notifications := api.Group("/notifications")
	notifications.Get("/", notificationHandler.List)
	notifications.Get("/all", notificationHandler.ListAll)
	notifications.Post("/", notificationHandler.Create)
	notifications.Put("/:id", notificationHandler.Update)
	notifications.Patch("/:id/viewed", notificationHandler.MarkViewed)
	notifications.Delete("/:id", notificationHandler.Delete)

	// Settings (Admin/Dev only)
	settings := api.Group("/settings")
	settings.Get("/screens", settingsHandler.GetScreens)
	settings.Get("/users", settingsHandler.GetUsers)
	settings.Post("/users", settingsHandler.CreateUser)
	settings.Put("/users/:id", settingsHandler.UpdateUser)
	settings.Delete("/users/:id", settingsHandler.DeleteUser)
	settings.Post("/users/:id/reset-password", settingsHandler.ResetUserPassword)
	settings.Patch("/users/:id/permissions", settingsHandler.UpdateUserPermissions)
	settings.Get("/me/permissions", settingsHandler.GetMyPermissions)

	// Inventory (queries Premium Storage)
	api.Get("/inventory", inventoryHandler.GetInventory)

	// QuickBooks Accounting (protected)
	qbAccounting := api.Group("/qb/accounting")
	qbAccounting.Get("/years", qbAccountingHandler.Years)
	qbAccounting.Get("/chart", qbAccountingHandler.Chart)
	qbAccounting.Get("/projects", qbAccountingHandler.Projects)
	qbAccounting.Get("/projects/detail", qbAccountingHandler.ProjectDetail)

	// Budget Control (protected, financial)
	budget := api.Group("/budget")
	budget.Get("/projects", budgetHandler.Projects)
	budget.Get("/projects/detail", budgetHandler.ProjectDetail)
	budget.Get("/customers", budgetHandler.Customers)
	// Taxonomy management (categories, mappings, per-project limits)
	budget.Get("/categories", budgetTaxonomyHandler.ListCategories)
	budget.Post("/categories", budgetTaxonomyHandler.CreateCategory)
	budget.Put("/categories/:id", budgetTaxonomyHandler.UpdateCategory)
	budget.Delete("/categories/:id", budgetTaxonomyHandler.DeleteCategory)
	budget.Get("/account-categories", budgetTaxonomyHandler.ListAccountMappings)
	budget.Put("/account-categories", budgetTaxonomyHandler.SetAccountMapping)
	budget.Get("/ghost-accounts", budgetTaxonomyHandler.ListGhostAccounts)
	budget.Put("/ghost-accounts", budgetTaxonomyHandler.SetGhostAccount)
	budget.Get("/vendor-categories", budgetTaxonomyHandler.ListVendorMappings)
	budget.Put("/vendor-categories", budgetTaxonomyHandler.SetVendorMapping)
	budget.Get("/project-limits", budgetTaxonomyHandler.ListProjectLimits)
	budget.Put("/project-limits", budgetTaxonomyHandler.SetProjectLimit)
	budget.Get("/project-dates", budgetTaxonomyHandler.GetProjectStartDate)
	budget.Put("/project-dates", budgetTaxonomyHandler.SetProjectStartDate)
	budget.Get("/project-vendor-categories", budgetTaxonomyHandler.ListProjectVendorCategories)
	budget.Put("/project-vendor-categories", budgetTaxonomyHandler.SetProjectVendorCategory)
	budget.Get("/vendor-limits", budgetTaxonomyHandler.ListVendorLimits)
	budget.Put("/vendor-limits", budgetTaxonomyHandler.SetVendorLimit)
	budget.Get("/account-limits", budgetTaxonomyHandler.ListAccountLimits)
	budget.Put("/account-limits", budgetTaxonomyHandler.SetAccountLimit)
	budget.Put("/account-limits/deadline", budgetTaxonomyHandler.SetAccountDeadline)
	budget.Get("/settings", budgetTaxonomyHandler.GetBudgetSettings)
	budget.Put("/settings", budgetTaxonomyHandler.SetBudgetSettings)
	budget.Get("/projects/account-payees", budgetHandler.AccountPayees)
	budget.Put("/payroll-supervisor", budgetTaxonomyHandler.SetPayrollSupervisor)
	budget.Get("/projects/account-history", budgetHandler.AccountPaidHistory)
	budget.Get("/projects/income-history", budgetHandler.IncomeTypeHistory)
	budget.Get("/projects/labor-estimate", budgetHandler.LaborEstimate)
	budget.Get("/projects/labor-estimate-summary", budgetHandler.LaborEstimateSummary)

	// QB Time → QBO labor mapping (initial mapping page)
	budget.Get("/qbtime-mapping/queue", qbtimeMappingHandler.Queue)
	budget.Get("/qbtime-mapping/jobsites", qbtimeMappingHandler.Jobsites)
	budget.Get("/qbtime-mapping/customers", qbtimeMappingHandler.Customers)
	budget.Post("/qbtime-mapping/accept", qbtimeMappingHandler.Accept)
	budget.Post("/qbtime-mapping/skip", qbtimeMappingHandler.Skip)
	budget.Post("/qbtime-mapping/unlink", qbtimeMappingHandler.Unlink)

	// Subcontractor Docs (compliance document tracking per subcontractor)
	subDocs := api.Group("/subcontractor-docs")
	subDocs.Get("/divisions", subcontractorDocsHandler.ListDivisions)
	subDocs.Get("/types", subcontractorDocsHandler.ListTypes)
	subDocs.Get("/contractors", subcontractorDocsHandler.ListContractors)
	// Recipient administration and test delivery are restricted server-side as
	// well as in the UI, so a direct API request cannot bypass the role rule.
	// The review is the page's own work, not an administrative action, so it
	// follows the module's permission instead of a role: reading it is open to
	// anyone who can open the page, and recording a verdict needs write. The
	// role check that was here locked out the very person the review e-mail is
	// addressed to.
	subDocs.Get("/workers-comp-review", middleware.RequireAuthFull(authService), middleware.RequirePermission(db, "subcontractor_docs", "read"), workersCompReviewHandler.Current)
	subDocs.Patch("/workers-comp-review/checks/:id", middleware.RequireAuthFull(authService), middleware.RequirePermission(db, "subcontractor_docs", "write"), workersCompReviewHandler.UpdateCheck)
	// Email Triggers — every automatic e-mail in the system, in one place.
	emailTriggers := api.Group("/email-triggers",
		middleware.RequireAuthFull(authService),
		middleware.RequireRole("dev", "owner", "manager"))
	emailTriggers.Get("/", emailTriggersHandler.List)
	emailTriggers.Put("/:key", emailTriggersHandler.Update)
	emailTriggers.Get("/:key/history", emailTriggersHandler.History)
	emailTriggers.Post("/:key/preview", emailTriggersHandler.Preview)
	emailTriggers.Post("/:key/test", emailTriggersHandler.SendTest)
	// Regras do e-mail de atraso da HVAC (HS-32), mesma permissão de Email Triggers.
	hvacDelayRulesHandler := handler.NewHVACDelayRulesHandler(db)
	delayRules := api.Group("/hvac-delay-rules",
		middleware.RequireAuthFull(authService),
		middleware.RequireRole("dev", "owner", "manager"))
	delayRules.Get("/", hvacDelayRulesHandler.List)
	delayRules.Post("/", hvacDelayRulesHandler.Create)
	delayRules.Put("/:id", hvacDelayRulesHandler.Update)
	delayRules.Delete("/:id", hvacDelayRulesHandler.Delete)

	subDocs.Post("/contractors", subcontractorDocsHandler.CreateContractor)
	subDocs.Put("/contractors/:id", subcontractorDocsHandler.UpdateContractor)
	subDocs.Delete("/contractors/:id", subcontractorDocsHandler.DeleteContractor)
	subDocs.Patch("/contractors/:id/archive", subcontractorDocsHandler.ArchiveContractor)
	subDocs.Put("/records", subcontractorDocsHandler.SetRecord)

	// Progress Release (SD-15): projetos com sub, do QuickBooks, e o andamento da release.
	api.Get("/machines/data", middleware.RequirePermission(db, "machines", "read"), handler.MachinesData(db))
	api.Get("/machines/table/:table", middleware.RequirePermission(db, "machines", "read"), handler.MachinesTable(db))
	api.Get("/machines/type-image/:id", middleware.RequirePermission(db, "machines", "read"), handler.MachineTypeImage())
	api.Put("/machines/type-image/:id", middleware.RequirePermission(db, "machines", "write"), handler.MachineTypeImageUpload())
	api.Get("/machines/reports/:name", middleware.RequirePermission(db, "machines", "read"), handler.MachinesReport(db))
	api.Get("/machines/files/:bucket/*", middleware.RequirePermission(db, "machines", "read"), handler.MachinesFile())
	api.Get("/machines/event-file-counts", middleware.RequirePermission(db, "machines", "read"), handler.MachinesEventFileCounts())
	api.Get("/machines/event-files/:id", middleware.RequirePermission(db, "machines", "read"), handler.MachinesEventFiles())
	api.Post("/machines/event-files/:id", middleware.RequirePermission(db, "machines", "write"), handler.MachinesEventFileUpload())
	api.Delete("/machines/event-files/:id/:name", middleware.RequirePermission(db, "machines", "write"), handler.MachinesEventFileDelete())
	api.Post("/machines/rows/:table", middleware.RequirePermission(db, "machines", "write"), handler.MachinesCreate(db))
	api.Put("/machines/rows/:table/:id", middleware.RequirePermission(db, "machines", "write"), handler.MachinesUpdate(db))
	api.Delete("/machines/rows/:table/:id", middleware.RequirePermission(db, "machines", "write"), handler.MachinesDelete(db))

	release := api.Group("/progress-release", middleware.RequirePermission(db, "progress_release", "read"))
	release.Get("/", progressReleaseHandler.List)
	release.Put("/:company/:customerId", middleware.RequirePermission(db, "progress_release", "write"), progressReleaseHandler.SaveProject)
	release.Put("/:company/:customerId/subs/:vendorId", middleware.RequirePermission(db, "progress_release", "write"), progressReleaseHandler.SaveSub)

	// Construction Buildings & Schedules
	buildings := api.Group("/buildings")
	buildings.Get("/event-types", buildingsHandler.ListEventTypes) // static — must be before /:id
	buildings.Get("/", buildingsHandler.ListBuildings)
	buildings.Post("/", buildingsHandler.CreateBuilding)
	buildings.Put("/:id", buildingsHandler.UpdateBuilding)
	buildings.Delete("/:id", buildingsHandler.DeleteBuilding)
	buildings.Get("/:id/schedule", buildingsHandler.GetSchedule)
	buildings.Post("/:id/schedule", buildingsHandler.UpsertSchedule)
	buildings.Delete("/:id/schedule", buildingsHandler.DeleteSchedule)
	buildings.Get("/:id/schedule/history", buildingsHandler.GetScheduleHistory)
	buildings.Get("/:id/schedule/row-meta", buildingsHandler.GetScheduleRowMeta)
	buildings.Patch("/:id/schedule/row-meta/:rowId", buildingsHandler.UpsertScheduleRowMeta)
	buildings.Get("/:id/schedule/row-comments", buildingsHandler.GetAllRowComments)
	buildings.Get("/:id/schedule/row-comments/:rowId", buildingsHandler.GetRowComments)
	buildings.Post("/:id/schedule/row-comments/:rowId", middleware.RequireAuthFull(authService), buildingsHandler.AddRowComment)
	buildings.Patch("/:id/schedule/row-comments/:commentId", middleware.RequireAuthFull(authService), buildingsHandler.EditRowComment)
	buildings.Delete("/:id/schedule/row-comments/:commentId", middleware.RequireAuthFull(authService), buildingsHandler.DeleteRowComment)
	buildings.Get("/:id/events", buildingsHandler.GetBuildingEvents)
	buildings.Post("/:id/events", buildingsHandler.AddBuildingEvent)
	buildings.Patch("/:id/events/:eventId", buildingsHandler.EditBuildingEvent)
	buildings.Delete("/:id/events/:eventId", buildingsHandler.DeleteBuildingEvent)
	buildings.Get("/:id/trades", buildingsHandler.GetTradeOwnership)
	buildings.Put("/:id/trades", buildingsHandler.UpsertTradeOwnership)

	// PCG Bids and Contracts — the contract document number lives here, not in
	// the browser: it is printed on paper somebody signs.
	pcg := api.Group("/pcg")
	pcg.Get("/contract-numbers", pcgContractNumberHandler.List)
	pcg.Post("/contract-numbers", pcgContractNumberHandler.Issue)
	pcg.Get("/projects", pcgProjectsHandler.List)
	pcg.Post("/projects", pcgProjectsHandler.Create)
	pcg.Patch("/projects/:id", pcgProjectsHandler.Update)
	pcg.Delete("/projects/:id", pcgProjectsHandler.Delete)
	pcg.Put("/projects/:id/trades/:tradeId", pcgProjectsHandler.UpsertTrade)
	pcg.Delete("/projects/:id/trades/:tradeId", pcgProjectsHandler.DeleteTrade)
	pcg.Post("/projects/:id/trades/:tradeId/events", pcgProjectsHandler.AddEvent)
	pcg.Patch("/projects/:id/trades/:tradeId/events/:eventId", pcgProjectsHandler.UpdateEvent)
	pcg.Delete("/projects/:id/trades/:tradeId/events/:eventId", pcgProjectsHandler.DeleteEvent)
	pcg.Get("/forms", pcgBidFormHandler.List)
	pcg.Post("/forms", pcgBidFormHandler.Create)
	pcg.Patch("/forms/:id", pcgBidFormHandler.SetAvailable)
	pcg.Delete("/forms/:id", pcgBidFormHandler.Delete)
	pcg.Get("/subcontractor-contacts", pcgProjectsHandler.ListSubcontractorContacts)
	pcg.Put("/subcontractor-contacts/:name", pcgProjectsHandler.UpsertSubcontractorContact)
	pcg.Get("/catalog", pcgProjectsHandler.GetCatalog)
	pcg.Put("/catalog", pcgProjectsHandler.SaveCatalog)
	pcg.Post("/catalog/imports", pcgProjectsHandler.ImportCatalog)


	// AI Chat (Aria)
	ai := api.Group("/ai")
	ai.Post("/chat", aiChatHandler.Chat)
	ai.Get("/conversations", aiChatHandler.ListConversations)
	ai.Delete("/conversations/:id", aiChatHandler.DeleteConversation)
	ai.Patch("/conversations/:id/title", aiChatHandler.UpdateTitle)
	ai.Get("/conversations/:id/messages", aiChatHandler.ListMessages)
	ai.Get("/context/:company", aiChatHandler.GetContext)
	ai.Patch("/context/:company", aiChatHandler.UpsertContext)

	// ── Background Jobs ──────────────────────────────────────────────────────
	jobCtx, jobCancel := context.WithCancel(context.Background())
	defer jobCancel()

	alertsJob := jobs.NewForecastAlertsJob(jobs.ForecastAlertsConfig{
		DB:         db,
		Email:      emailSender,
		Recipients: alertRecipients,
	})
	permitAlertsJob := jobs.NewForecastPermitAlertsJob(jobs.ForecastAlertsConfig{
		DB:         db,
		Email:      emailSender,
		Recipients: alertRecipients,
	})
	hvacPurchaseAlertsJob := jobs.NewHVACPurchaseAlertsJob(jobs.ForecastAlertsConfig{
		DB:       db,
		Email:    emailSender,
		Triggers: emailTriggerService,
	})
	hvacDelayAlertsJob := jobs.NewHVACDelayAlertsJob(jobs.ForecastAlertsConfig{
		DB:       db,
		Email:    emailSender,
		Triggers: emailTriggerService,
	})
	workersCompReviewJob := jobs.NewWorkersCompReviewJob(workersCompReviewService)

	qbSyncJob := jobs.NewQBSyncJob(jobs.QBSyncConfig{
		Syncer:   quickbooks.NewSyncer(db),
		OAuthSvc: qbOAuthService,
		Sandbox:  cfg.App.Env != "production",
	})

	// A varredura mensal de órfãos do R2 saiu daqui (BuilderLog, BR-1): o bucket
	// passou a ser compartilhado com o BuilderLog, e o que ele grava não tem dono
	// neste banco. Quem varre o bucket agora é o BuilderLog, por tenant, dentro
	// dos prefixos que conhece.
	// Marca no Forecast os documentos que já subiram no BuilderLog (F-21/F-22).
	builderLogSyncJob := jobs.NewBuilderLogSyncJob(db, os.Getenv("BUILDERLOG_API_TOKEN"))

	progressReleaseJob := jobs.NewProgressReleaseJob(progressReleaseService, emailTriggerService, emailSender)

	machinesSyncJob := jobs.NewMachinesSyncJob(db, os.Getenv("MACHINES_API_TOKEN"))

	storageSyncJob := jobs.NewStorageSyncJob(db, os.Getenv("PREMIUM_STORAGE_URL"), os.Getenv("PREMIUM_STORAGE_KEY"))

	scheduler := jobs.NewScheduler(alertsJob, permitAlertsJob, hvacPurchaseAlertsJob, hvacDelayAlertsJob, workersCompReviewJob, qbSyncJob, builderLogSyncJob, progressReleaseJob, machinesSyncJob, storageSyncJob)
	go scheduler.Start(jobCtx)

	// ── Graceful Shutdown ─────────────────────────────────────────────────────
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)

	go func() {
		addr := fmt.Sprintf(":%s", cfg.App.Port)
		logger.Info("server starting", "addr", addr, "env", cfg.App.Env)
		if err := app.Listen(addr); err != nil {
			logger.Error("server error", "error", err)
		}
	}()

	<-quit
	logger.Info("shutting down server...")
	jobCancel()
	if err := app.Shutdown(); err != nil {
		logger.Error("shutdown error", "error", err)
	}
	logger.Info("server stopped")
}

func errorHandler(c *fiber.Ctx, err error) error {
	code := fiber.StatusInternalServerError
	var e *fiber.Error
	if errors.As(err, &e) {
		code = e.Code
	}
	codeStr := "INTERNAL_ERROR"
	switch code {
	case fiber.StatusBadRequest:
		codeStr = "BAD_REQUEST"
	case fiber.StatusUnauthorized:
		codeStr = "UNAUTHORIZED"
	case fiber.StatusForbidden:
		codeStr = "FORBIDDEN"
	case fiber.StatusNotFound:
		codeStr = "NOT_FOUND"
	}
	return c.Status(code).JSON(fiber.Map{
		"error": err.Error(),
		"code":  codeStr,
	})
}
