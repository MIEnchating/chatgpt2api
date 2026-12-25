package service

import (
	"crypto/hmac"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"chatgpt2api/internal/storage"
	"chatgpt2api/internal/util"
)

const (
	AuthRoleAdmin = "admin"
	AuthRoleUser  = "user"

	AuthKindSession = "session"

	AuthProviderLocal   = "local"
	AuthProviderLinuxDo = "linuxdo"
	AuthProviderNewAPI  = "newapi"
	AuthProviderSub2API = "sub2api"

	DefaultManagedRoleID = "default-user"

	rbacRolesDocumentName = "rbac_roles.json"
	AuthSessionLifetime   = 30 * 24 * time.Hour
)

var ErrAuthUserCreationDisabled = authError("auth user creation is disabled")
var ErrAuthUserDisabled = authError("用户已被禁用")

type AuthPersistenceError struct {
	Err error
}

func (e AuthPersistenceError) Error() string {
	return "auth persistence failed"
}

func (e AuthPersistenceError) Unwrap() error {
	return e.Err
}

type Identity struct {
	SSOReference    string `json:"-"`
	SSOIssuer       string `json:"-"`
	ID              string
	Username        string
	Name            string
	Role            string
	RoleID          string
	RoleName        string
	Provider        string
	OwnerID         string
	CredentialID    string
	CredentialName  string
	Kind            string
	MenuPaths       []string
	APIPermissions  []string
	DisabledModules []string
}

type AuthOwner struct {
	ID           string
	Name         string
	Provider     string
	LinuxDoLevel string
}

type ManagedRole struct {
	ID              string
	Name            string
	Description     string
	Builtin         bool
	MenuPaths       []string
	APIPermissions  []string
	DisabledModules []string
	CreatedAt       string
	UpdatedAt       string
}

func (r ManagedRole) PermissionSet() PermissionSet {
	return PermissionSet{
		MenuPaths:       NormalizeMenuPermissions(r.MenuPaths),
		APIPermissions:  NormalizeAPIPermissions(r.APIPermissions),
		DisabledModules: r.DisabledModules,
	}
}

type AuthService struct {
	mu              sync.Mutex
	storage         storage.Backend
	roleStore       storage.JSONDocumentBackend
	accounts        []PasswordAccount
	items           []map[string]any
	roles           []ManagedRole
	lastUsedFlushAt map[string]time.Time
}

func NewAuthService(backend storage.Backend) (*AuthService, error) {
	if backend == nil {
		return nil, fmt.Errorf("auth storage backend is required")
	}
	s := &AuthService{storage: backend, roleStore: jsonDocumentStoreFromBackend(backend), lastUsedFlushAt: map[string]time.Time{}}
	var err error
	s.roles, err = s.loadRoles()
	if err != nil {
		return nil, fmt.Errorf("load auth roles: %w", err)
	}
	s.accounts, err = s.loadPasswordAccounts()
	if err != nil {
		return nil, fmt.Errorf("load password accounts: %w", err)
	}
	var sanitizeCredentials bool
	s.items, sanitizeCredentials, err = s.load()
	if err != nil {
		return nil, fmt.Errorf("load auth credentials: %w", err)
	}
	s.syncPasswordAccountsToItems()
	s.applyRolesToItems()
	if sanitizeCredentials {
		if err := s.saveLocked(); err != nil {
			return nil, fmt.Errorf("sanitize stored auth credentials: %w", err)
		}
	}
	return s, nil
}

func (s *AuthService) ListUsers() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return listManagedAuthUsersLocked(s.items, s.roles, s.accounts)
}

func (s *AuthService) ListRoles() []map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	return publicManagedRolesLocked(s.roles, s.items, s.accounts)
}

func (s *AuthService) RoleExists(id string) bool {
	id = util.Clean(id)
	if id == "" {
		id = DefaultManagedRoleID
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	_, ok := managedRoleByIDLocked(s.roles, id)
	return ok
}

func (s *AuthService) CreateRole(updates map[string]any) (map[string]any, error) {
	name := util.Clean(updates["name"])
	if name == "" {
		return nil, authError("role name is required")
	}
	permissions := DefaultPermissionSetForRole(AuthRoleUser)
	if value, ok := updates["menu_paths"]; ok {
		permissions.MenuPaths = NormalizeMenuPermissions(util.AsStringSlice(value))
	}
	if value, ok := updates["api_permissions"]; ok {
		permissions.APIPermissions = NormalizeAPIPermissions(util.AsStringSlice(value))
	}
	if value, ok := updates["disabled_modules"]; ok {
		modules, err := parseDisabledModules(value)
		if err != nil {
			return nil, err
		}
		permissions.DisabledModules = modules
	}
	now := util.NowISO()
	role := ManagedRole{
		ID:              "role_" + util.NewHex(10),
		Name:            name,
		Description:     util.Clean(updates["description"]),
		MenuPaths:       permissions.MenuPaths,
		APIPermissions:  permissions.APIPermissions,
		DisabledModules: permissions.DisabledModules,
		CreatedAt:       now,
		UpdatedAt:       now,
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	if managedRoleNameExistsLocked(s.roles, "", name) {
		return nil, authError("role name already exists")
	}
	previousRoles := append([]ManagedRole(nil), s.roles...)
	previousItems := cloneAuthItems(s.items)
	s.roles = append(s.roles, role)
	sortManagedRoles(s.roles)
	if err := s.saveRolesLocked(); err != nil {
		s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
		return nil, err
	}
	counts := managedRoleUserCountsLocked(s.items, s.accounts)
	return publicManagedRole(role, counts[role.ID]), nil
}

func (s *AuthService) UpdateRole(id string, updates map[string]any) (map[string]any, error) {
	id = util.Clean(id)
	if id == "" {
		return nil, authError("role id is required")
	}
	_, hasName := updates["name"]
	_, hasDescription := updates["description"]
	_, hasMenuPaths := updates["menu_paths"]
	_, hasAPIPermissions := updates["api_permissions"]
	_, hasModules := updates["disabled_modules"]
	if !hasName && !hasDescription && !hasMenuPaths && !hasAPIPermissions && !hasModules {
		return nil, authError("no updates provided")
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	for index, role := range s.roles {
		if role.ID != id {
			continue
		}
		previousRoles := append([]ManagedRole(nil), s.roles...)
		previousItems := cloneAuthItems(s.items)
		next := role
		if hasName {
			name := util.Clean(updates["name"])
			if name == "" {
				return nil, authError("role name is required")
			}
			if managedRoleNameExistsLocked(s.roles, role.ID, name) {
				return nil, authError("role name already exists")
			}
			next.Name = name
		}
		if hasDescription {
			next.Description = util.Clean(updates["description"])
		}
		if hasMenuPaths {
			next.MenuPaths = NormalizeMenuPermissions(util.AsStringSlice(updates["menu_paths"]))
		}
		if hasAPIPermissions {
			next.APIPermissions = NormalizeAPIPermissions(util.AsStringSlice(updates["api_permissions"]))
		}
		if hasModules {
			modules, err := parseDisabledModules(updates["disabled_modules"])
			if err != nil {
				return nil, err
			}
			next.DisabledModules = modules
		}
		next.Builtin = role.Builtin
		next.UpdatedAt = util.NowISO()
		s.roles[index] = next
		sortManagedRoles(s.roles)
		for _, item := range s.items {
			if util.Clean(item["role"]) == AuthRoleUser && managedAuthRoleID(item) == next.ID {
				applyManagedRoleToAuthItem(item, next)
			}
		}
		if err := s.saveAuthAndRolesLocked(); err != nil {
			s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
			return nil, err
		}
		counts := managedRoleUserCountsLocked(s.items, s.accounts)
		return publicManagedRole(next, counts[next.ID]), nil
	}
	return nil, authError("role not found")
}

func (s *AuthService) DeleteRole(id string) (bool, error) {
	id = util.Clean(id)
	if id == "" {
		return false, authError("role id is required")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	role, ok := managedRoleByIDLocked(s.roles, id)
	if !ok {
		return false, nil
	}
	if role.Builtin {
		return false, authError("builtin role cannot be deleted")
	}
	counts := managedRoleUserCountsLocked(s.items, s.accounts)
	if counts[id] > 0 {
		return false, authError("role is assigned to users")
	}
	previousRoles := append([]ManagedRole(nil), s.roles...)
	previousItems := cloneAuthItems(s.items)
	next := s.roles[:0]
	for _, item := range s.roles {
		if item.ID != id {
			next = append(next, item)
		}
	}
	s.roles = next
	if err := s.saveAuthAndRolesLocked(); err != nil {
		s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
		return false, err
	}
	return true, nil
}

func (s *AuthService) PermissionCatalog() map[string]any {
	return map[string]any{
		"menus": AllMenuPermissions(),
		"apis":  AllAPIPermissions(),
	}
}

func (s *AuthService) UpsertNewAPISession(user NewAPIUser) (*Identity, string, error) {
	user.Username = util.Clean(user.Username)
	if user.ID <= 0 || user.Username == "" {
		return nil, "", errAuthOwnerRequired()
	}
	role := AuthRoleUser
	if user.IsAdmin {
		role = AuthRoleAdmin
	}
	name := util.Clean(user.DisplayName)
	if name == "" {
		name = user.Username
	}
	provider := util.Clean(user.Provider)
	if provider == "" {
		provider = AuthProviderNewAPI
	}
	subjectPrefix := util.Clean(user.SubjectPrefix)
	if subjectPrefix == "" {
		subjectPrefix = provider
	}
	owner := AuthOwner{
		ID:       fmt.Sprintf("%s:%d", subjectPrefix, user.ID),
		Name:     name,
		Provider: provider,
	}
	raw := "sess-" + util.RandomTokenURL(32)
	now := util.NowISO()

	s.mu.Lock()
	if err := s.refreshAuthStateLocked(); err != nil {
		s.mu.Unlock()
		return nil, "", AuthPersistenceError{Err: err}
	}
	previousItems := cloneAuthItems(s.items)
	previousRoles := append([]ManagedRole(nil), s.roles...)
	ownerSeen := false
	ownerHasEnabled := false
	for _, item := range s.items {
		if util.Clean(item["owner_id"]) != owner.ID {
			continue
		}
		ownerSeen = true
		if util.ToBool(util.ValueOr(item["enabled"], true)) {
			ownerHasEnabled = true
		}
	}
	if ownerSeen && !ownerHasEnabled {
		s.mu.Unlock()
		return nil, "", ErrAuthUserDisabled
	}
	for index, item := range s.items {
		if util.Clean(item["kind"]) != AuthKindSession ||
			util.Clean(item["provider"]) != provider ||
			util.Clean(item["owner_id"]) != owner.ID {
			continue
		}
		next := util.CopyMap(item)
		next["id"] = util.NewHex(12)
		next["name"] = name
		delete(next, "key")
		next["key_hash"] = util.SHA256Hex(raw)
		next["enabled"] = true
		next["owner_name"] = name
		next["username"] = user.Username
		next["email"] = user.Email
		next["last_used_at"] = nil
		next["updated_at"] = now
		next["expires_at"] = authSessionExpiry(now)
		applySSOBinding(next, user)
		next["role"] = role
		s.applyNewAPISessionRoleLocked(next, role, owner.ID)
		s.items[index] = next
		guardRole := authItemUsesManagedRole(next)
		var err error
		if guardRole {
			err = s.saveAuthAndRolesLocked()
		} else {
			err = s.saveLocked()
		}
		if err != nil {
			if guardRole {
				s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
			} else {
				s.restoreAuthItemsAfterSaveFailureLocked(previousItems, err)
			}
			s.mu.Unlock()
			return nil, "", err
		}
		s.pruneLastUsedFlushAtLocked()
		identity := identityForAuthItem(next)
		s.mu.Unlock()
		return identity, raw, nil
	}

	item := newAuthItem(role, name, owner, raw)
	item["username"] = user.Username
	item["email"] = user.Email
	item["enabled"] = true
	applySSOBinding(item, user)
	item["updated_at"] = now
	s.applyNewAPISessionRoleLocked(item, role, owner.ID)
	s.items = append(s.items, item)
	guardRole := authItemUsesManagedRole(item)
	var err error
	if guardRole {
		err = s.saveAuthAndRolesLocked()
	} else {
		err = s.saveLocked()
	}
	if err != nil {
		if guardRole {
			s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
		} else {
			s.restoreAuthItemsAfterSaveFailureLocked(previousItems, err)
		}
		s.mu.Unlock()
		return nil, "", err
	}
	s.pruneLastUsedFlushAtLocked()
	identity := identityForAuthItem(item)
	s.mu.Unlock()
	return identity, raw, nil
}

func (s *AuthService) applyNewAPISessionRoleLocked(item map[string]any, role, ownerID string) {
	if role == AuthRoleAdmin {
		item["role_id"] = AuthRoleAdmin
		item["role_name"] = "管理员"
		applyPermissionSet(item, DefaultPermissionSetForRole(AuthRoleAdmin))
		return
	}
	roleID, _ := managedAuthRoleIDLocked(s.items, s.accounts, ownerID)
	s.applyRoleToAuthItem(item, roleID)
}

func (s *AuthService) UpdateUser(id string, updates map[string]any) (map[string]any, error) {
	id = util.Clean(id)
	if id == "" {
		return nil, nil
	}
	_, hasName := updates["name"]
	_, hasEnabled := updates["enabled"]
	_, hasRoleID := updates["role_id"]
	if !hasName && !hasEnabled && !hasRoleID {
		return nil, nil
	}
	name := util.Clean(updates["name"])
	enabled := util.ToBool(updates["enabled"])
	roleID := util.Clean(updates["role_id"])
	if hasRoleID && roleID == "" {
		roleID = DefaultManagedRoleID
	}
	now := util.NowISO()

	s.mu.Lock()
	defer s.mu.Unlock()
	var selectedRole ManagedRole
	if hasRoleID {
		role, ok := managedRoleByIDLocked(s.roles, roleID)
		if !ok {
			return nil, nil
		}
		selectedRole = role
	}
	previousAccounts := append([]PasswordAccount(nil), s.accounts...)
	previousRoles := append([]ManagedRole(nil), s.roles...)
	previousItems := cloneAuthItems(s.items)
	changed := false
	for index, account := range s.accounts {
		if account.ID != id || account.Role != AuthRoleUser {
			continue
		}
		next := account
		if hasName {
			next.Name = name
			if next.Name == "" {
				next.Name = account.Username
			}
		}
		if hasEnabled {
			next.Enabled = enabled
		}
		if hasRoleID {
			next.RoleID = selectedRole.ID
		}
		next.UpdatedAt = now
		s.accounts[index] = next
		changed = true
	}
	accountDisplayName := ""
	if account, ok := passwordAccountByIDLocked(s.accounts, id); ok {
		accountDisplayName = account.DisplayName()
	}
	for index, item := range s.items {
		if managedAuthUserID(item) != id {
			continue
		}
		next := util.CopyMap(item)
		if hasName {
			itemName := name
			if itemName == "" {
				itemName = accountDisplayName
			}
			if itemName == "" {
				itemName = defaultSessionName()
			}
			if util.Clean(next["owner_id"]) != "" {
				next["owner_name"] = itemName
				if util.Clean(next["kind"]) == AuthKindSession {
					next["name"] = itemName
				}
			} else {
				next["name"] = itemName
			}
		}
		if hasEnabled {
			next["enabled"] = enabled
		}
		if hasRoleID {
			applyManagedRoleToAuthItem(next, selectedRole)
		}
		next["updated_at"] = now
		s.items[index] = next
		changed = true
	}
	if !changed {
		return nil, nil
	}
	account, hasPasswordAccount := passwordAccountByIDLocked(s.accounts, id)
	hasPasswordAccount = hasPasswordAccount && account.Role == AuthRoleUser
	hasManagedRoleUpdate := hasRoleID
	var err error
	switch {
	case hasManagedRoleUpdate && hasPasswordAccount:
		err = s.saveCompleteAuthStateLocked()
	case hasManagedRoleUpdate:
		err = s.saveAuthAndRolesLocked()
	case hasPasswordAccount:
		err = s.saveAuthAndPasswordAccountsLocked()
	default:
		err = s.saveLocked()
	}
	if err != nil {
		switch {
		case hasManagedRoleUpdate && hasPasswordAccount:
			s.restoreCompleteAuthStateAfterSaveFailureLocked(previousAccounts, previousRoles, previousItems, err)
		case hasManagedRoleUpdate:
			s.restoreAuthRolesAfterSaveFailureLocked(previousRoles, previousItems, err)
		case hasPasswordAccount:
			s.restoreAuthAccountsAfterSaveFailureLocked(previousAccounts, previousItems, err)
		default:
			s.restoreAuthItemsAfterSaveFailureLocked(previousItems, err)
		}
		return nil, err
	}
	s.pruneLastUsedFlushAtLocked()
	return managedAuthUserByIDLocked(s.items, s.roles, s.accounts, id), nil
}

func (s *AuthService) DeleteUser(id string) (bool, error) {
	id = util.Clean(id)
	if id == "" {
		return false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	previousAccounts := append([]PasswordAccount(nil), s.accounts...)
	previousItems := cloneAuthItems(s.items)
	removed := false
	removedAccount := false
	nextAccounts := s.accounts[:0]
	for _, account := range s.accounts {
		if account.ID == id && account.Role == AuthRoleUser {
			removed = true
			removedAccount = true
			continue
		}
		nextAccounts = append(nextAccounts, account)
	}
	s.accounts = nextAccounts
	next := s.items[:0]
	for _, item := range s.items {
		if managedAuthUserID(item) == id {
			removed = true
			continue
		}
		next = append(next, item)
	}
	if !removed {
		return false, nil
	}
	s.items = next
	var err error
	if removedAccount {
		err = s.saveAuthAndPasswordAccountsLocked()
	} else {
		err = s.saveLocked()
	}
	if err != nil {
		s.restoreAuthAccountsAfterSaveFailureLocked(previousAccounts, previousItems, err)
		return false, err
	}
	s.pruneLastUsedFlushAtLocked()
	return true, nil
}

// Authenticate returns nil both for an unknown credential and for an unreadable auth store; use AuthenticateWithError to tell them apart.
func (s *AuthService) Authenticate(raw string) *Identity {
	var ignored error
	return s.authenticate(raw, &ignored)
}

// AuthenticateWithError returns an AuthPersistenceError when auth storage cannot be read, so callers can answer 503 instead of 401.
func (s *AuthService) AuthenticateWithError(raw string) (*Identity, error) {
	var backendErr error
	identity := s.authenticate(raw, &backendErr)
	if backendErr != nil {
		return nil, AuthPersistenceError{Err: backendErr}
	}
	return identity, nil
}

func (s *AuthService) authenticate(raw string, backendErr *error) *Identity {
	candidate := util.Clean(raw)
	if candidate == "" {
		return nil
	}
	hash := util.SHA256Hex(candidate)
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.refreshAuthStateLocked(); err != nil {
		*backendErr = err
		return nil
	}
	for index, item := range s.items {
		if !util.ToBool(util.ValueOr(item["enabled"], true)) {
			continue
		}
		if util.Clean(item["kind"]) != AuthKindSession || authSessionExpired(item, time.Now().UTC()) {
			continue
		}
		stored := util.Clean(item["key_hash"])
		if stored == "" || !hmac.Equal([]byte(stored), []byte(hash)) {
			continue
		}
		next := util.CopyMap(item)
		now := time.Now().UTC()
		next["last_used_at"] = now.Format(time.RFC3339Nano)
		s.items[index] = next
		id := util.Clean(next["id"])
		if last, ok := s.lastUsedFlushAt[id]; !ok || now.Sub(last) >= time.Minute {
			if err := s.saveLocked(); err == nil {
				s.lastUsedFlushAt[id] = now
			} else {
				s.items[index] = item
				if errors.Is(err, storage.ErrConcurrentRowUpdate) {
					if err := s.refreshAuthStateLocked(); err != nil {
						*backendErr = err
						return nil
					}
					for _, current := range s.items {
						if util.Clean(current["kind"]) != AuthKindSession ||
							!util.ToBool(util.ValueOr(current["enabled"], true)) ||
							authSessionExpired(current, now) {
							continue
						}
						if hmac.Equal([]byte(util.Clean(current["key_hash"])), []byte(hash)) {
							return identityForAuthItem(current)
						}
					}
					return nil
				}
			}
		}
		return identityForAuthItem(next)
	}
	return nil
}

func (s *AuthService) RevokeSessions(rawTokens ...string) (int, error) {
	hashes := make([]string, 0, len(rawTokens))
	seen := make(map[string]struct{}, len(rawTokens))
	for _, raw := range rawTokens {
		candidate := util.Clean(raw)
		if candidate == "" {
			continue
		}
		hash := util.SHA256Hex(candidate)
		if _, exists := seen[hash]; exists {
			continue
		}
		seen[hash] = struct{}{}
		hashes = append(hashes, hash)
	}
	if len(hashes) == 0 {
		return 0, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.refreshAuthStateLocked(); err != nil {
		return 0, AuthPersistenceError{Err: err}
	}
	previous := cloneAuthItems(s.items)
	next := make([]map[string]any, 0, len(s.items))
	removed := 0
	now := time.Now().UTC()
	for _, item := range s.items {
		if util.Clean(item["kind"]) == AuthKindSession && !authSessionExpired(item, now) && authHashMatchesAny(util.Clean(item["key_hash"]), hashes) {
			removed++
			// External accounts keep their managed role and disabled state here.
			item = util.CopyMap(item)
			item["expires_at"] = now.Format(time.RFC3339Nano)
			item["updated_at"] = now.Format(time.RFC3339Nano)
		}
		next = append(next, item)
	}
	if removed == 0 {
		return 0, nil
	}
	s.items = next
	if err := s.saveLocked(); err != nil {
		s.restoreAuthItemsAfterSaveFailureLocked(previous, err)
		return 0, err
	}
	s.pruneLastUsedFlushAtLocked()
	return removed, nil
}

func authHashMatchesAny(stored string, candidates []string) bool {
	for _, candidate := range candidates {
		if hmac.Equal([]byte(stored), []byte(candidate)) {
			return true
		}
	}
	return false
}

func authSessionExpired(item map[string]any, now time.Time) bool {
	expiresAt, err := time.Parse(time.RFC3339Nano, util.Clean(item["expires_at"]))
	return err != nil || !expiresAt.After(now)
}

func authSessionExpiry(now string) string {
	issuedAt, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(now))
	if err != nil {
		issuedAt = time.Now().UTC()
	}
	return issuedAt.Add(AuthSessionLifetime).Format(time.RFC3339Nano)
}

func cloneAuthItems(items []map[string]any) []map[string]any {
	cloned := make([]map[string]any, len(items))
	for index, item := range items {
		cloned[index] = util.CopyMap(item)
	}
	return cloned
}

func (s *AuthService) pruneLastUsedFlushAtLocked() {
	if len(s.lastUsedFlushAt) == 0 {
		return
	}
	activeSessionIDs := make(map[string]struct{}, len(s.items))
	for _, item := range s.items {
		if util.Clean(item["kind"]) != AuthKindSession || authSessionExpired(item, time.Now().UTC()) {
			continue
		}
		if id := util.Clean(item["id"]); id != "" {
			activeSessionIDs[id] = struct{}{}
		}
	}
	for id := range s.lastUsedFlushAt {
		if _, exists := activeSessionIDs[id]; !exists {
			delete(s.lastUsedFlushAt, id)
		}
	}
}

func (s *AuthService) restoreAuthItemsAfterSaveFailureLocked(previous []map[string]any, saveErr error) {
	s.items = previous
	s.reloadAuthItemsAfterConflictLocked(saveErr)
}

func (s *AuthService) restoreAuthAccountsAfterSaveFailureLocked(previousAccounts []PasswordAccount, previousItems []map[string]any, saveErr error) {
	s.accounts = previousAccounts
	s.items = previousItems
	reloadAuthRelatedStateAfterConflictLocked(s, saveErr, s.loadPasswordAccounts, func(accounts []PasswordAccount) {
		s.accounts = accounts
	})
}

func (s *AuthService) restoreAuthRolesAfterSaveFailureLocked(previousRoles []ManagedRole, previousItems []map[string]any, saveErr error) {
	s.roles = previousRoles
	s.items = previousItems
	if !errors.Is(saveErr, storage.ErrConcurrentRowUpdate) {
		return
	}
	previousAccounts := append([]PasswordAccount(nil), s.accounts...)
	accounts, accountsErr := s.loadPasswordAccounts()
	roles, rolesErr := s.loadRoles()
	items, _, itemsErr := s.load()
	if accountsErr != nil || rolesErr != nil || itemsErr != nil {
		s.accounts = previousAccounts
		return
	}
	s.accounts = accounts
	s.roles = roles
	s.applyLoadedAuthItemsLocked(items)
}

func (s *AuthService) restoreCompleteAuthStateAfterSaveFailureLocked(previousAccounts []PasswordAccount, previousRoles []ManagedRole, previousItems []map[string]any, saveErr error) {
	s.accounts = previousAccounts
	s.roles = previousRoles
	s.items = previousItems
	if !errors.Is(saveErr, storage.ErrConcurrentRowUpdate) {
		return
	}
	accounts, accountsErr := s.loadPasswordAccounts()
	roles, rolesErr := s.loadRoles()
	items, _, itemsErr := s.load()
	if accountsErr != nil || rolesErr != nil || itemsErr != nil {
		return
	}
	s.accounts = accounts
	s.roles = roles
	s.applyLoadedAuthItemsLocked(items)
}

func reloadAuthRelatedStateAfterConflictLocked[T any](s *AuthService, saveErr error, loadRelated func() (T, error), applyRelated func(T)) {
	if !errors.Is(saveErr, storage.ErrConcurrentRowUpdate) {
		return
	}
	related, relatedErr := loadRelated()
	items, _, itemsErr := s.load()
	if relatedErr != nil || itemsErr != nil {
		return
	}
	applyRelated(related)
	s.applyLoadedAuthItemsLocked(items)
}

func (s *AuthService) reloadAuthItemsAfterConflictLocked(saveErr error) {
	if !errors.Is(saveErr, storage.ErrConcurrentRowUpdate) {
		return
	}
	_ = s.refreshAuthStateLocked()
}

func (s *AuthService) refreshAuthStateLocked() error {
	accounts, err := s.loadPasswordAccounts()
	if err != nil {
		return err
	}
	roles, err := s.loadRoles()
	if err != nil {
		return err
	}
	items, _, err := s.load()
	if err != nil {
		return err
	}
	s.accounts = accounts
	s.roles = roles
	// Session permissions are persisted together with account and role changes.
	// Do not overwrite them with related documents read before a concurrent change.
	s.items = items
	s.pruneLastUsedFlushAtLocked()
	return nil
}

func (s *AuthService) applyLoadedAuthItemsLocked(items []map[string]any) {
	s.items = items
	s.syncPasswordAccountsToItems()
	s.applyRolesToItems()
	s.pruneLastUsedFlushAtLocked()
}

func (s *AuthService) load() ([]map[string]any, bool, error) {
	items, err := s.storage.LoadAuthKeys()
	if err != nil {
		return nil, false, err
	}
	out := make([]map[string]any, 0, len(items))
	sessionIndexes := make(map[string]int, len(items))
	sanitizeCredentials := false
	for _, item := range items {
		kind := util.Clean(item["kind"])
		if kind != AuthKindSession {
			sanitizeCredentials = true
			continue
		}
		if util.Clean(item["key"]) != "" {
			sanitizeCredentials = true
		}
		normalized := normalizeAuthItem(item)
		if normalized == nil {
			sanitizeCredentials = true
			continue
		}
		sessionKey := authSessionOwnerKey(normalized)
		if sessionKey == "" {
			sanitizeCredentials = true
			continue
		}
		if index, exists := sessionIndexes[sessionKey]; exists {
			sanitizeCredentials = true
			if authSessionIsNewer(normalized, out[index]) {
				out[index] = normalized
			}
			continue
		}
		sessionIndexes[sessionKey] = len(out)
		out = append(out, normalized)
	}
	return out, sanitizeCredentials, nil
}

func authSessionOwnerKey(item map[string]any) string {
	provider := util.Clean(item["provider"])
	ownerID := util.Clean(item["owner_id"])
	if provider == "" || ownerID == "" {
		return ""
	}
	return provider + "\x00" + ownerID
}

func authSessionIsNewer(candidate, current map[string]any) bool {
	candidateTime := authSessionMutationTime(candidate)
	currentTime := authSessionMutationTime(current)
	if !candidateTime.Equal(currentTime) {
		return candidateTime.After(currentTime)
	}
	return util.Clean(candidate["id"]) > util.Clean(current["id"])
}

func authSessionMutationTime(item map[string]any) time.Time {
	for _, field := range []string{"updated_at", "created_at"} {
		if parsed, err := time.Parse(time.RFC3339Nano, util.Clean(item[field])); err == nil {
			return parsed
		}
	}
	return time.Time{}
}

func (s *AuthService) loadRoles() ([]ManagedRole, error) {
	raw, err := s.loadAuthDocument(rbacRolesDocumentName)
	if err != nil {
		return nil, err
	}
	return normalizeManagedRoles(raw), nil
}

func (s *AuthService) loadPasswordAccounts() ([]PasswordAccount, error) {
	raw, err := s.loadAuthDocument(passwordAccountsDocumentName)
	if err != nil {
		return nil, err
	}
	return normalizePasswordAccounts(raw), nil
}

func (s *AuthService) loadAuthDocument(name string) (any, error) {
	if s.roleStore == nil {
		return nil, nil
	}
	return storage.LoadJSONDocumentBounded(s.roleStore, name)
}

func (s *AuthService) saveLocked() error {
	if err := s.storage.SaveAuthKeys(s.items); err != nil {
		return AuthPersistenceError{Err: err}
	}
	return nil
}

func (s *AuthService) savePasswordAccountsLocked() error {
	return s.saveAuthDocumentLocked(passwordAccountsDocumentName, storedAuthDocument(s.accounts, storedPasswordAccount))
}

func (s *AuthService) saveAuthAndPasswordAccountsLocked() error {
	return s.saveAuthAndDocumentLocked(passwordAccountsDocumentName, storedAuthDocument(s.accounts, storedPasswordAccount))
}

func (s *AuthService) saveAuthAndRolesLocked() error {
	return s.saveAuthAndDocumentLocked(rbacRolesDocumentName, storedAuthDocument(s.roles, storedManagedRole))
}

func (s *AuthService) saveCompleteAuthStateLocked() error {
	return s.saveAuthStateLocked(map[string]any{
		passwordAccountsDocumentName: storedAuthDocument(s.accounts, storedPasswordAccount),
		rbacRolesDocumentName:        storedAuthDocument(s.roles, storedManagedRole),
	})
}

func (s *AuthService) saveRolesLocked() error {
	return s.saveAuthDocumentLocked(rbacRolesDocumentName, storedAuthDocument(s.roles, storedManagedRole))
}

func storedAuthDocument[T any](values []T, encode func(T) map[string]any) map[string]any {
	items := make([]map[string]any, 0, len(values))
	for _, value := range values {
		items = append(items, encode(value))
	}
	return map[string]any{"items": items}
}

func (s *AuthService) saveAuthDocumentLocked(name string, document map[string]any) error {
	if s.roleStore == nil {
		return AuthPersistenceError{Err: fmt.Errorf("auth document storage is required")}
	}
	if err := storage.SaveJSONDocumentBounded(s.roleStore, name, document); err != nil {
		return AuthPersistenceError{Err: err}
	}
	return nil
}

func (s *AuthService) saveAuthAndDocumentLocked(name string, document map[string]any) error {
	return s.saveAuthStateLocked(map[string]any{name: document})
}

func (s *AuthService) saveAuthStateLocked(documents map[string]any) error {
	store, ok := s.storage.(storage.AuthStateBackend)
	if !ok {
		return AuthPersistenceError{Err: fmt.Errorf("atomic auth state storage is required")}
	}
	if err := store.SaveAuthState(s.items, documents); err != nil {
		return AuthPersistenceError{Err: err}
	}
	return nil
}

func (s *AuthService) applyRolesToItems() {
	for _, item := range s.items {
		s.applyRoleToAuthItem(item, managedAuthRoleID(item))
	}
}

func (s *AuthService) syncPasswordAccountsToItems() {
	accountsByID := make(map[string]PasswordAccount, len(s.accounts))
	for _, account := range s.accounts {
		if account.ID != "" {
			accountsByID[account.ID] = account
		}
	}
	for _, item := range s.items {
		if util.Clean(item["provider"]) != AuthProviderLocal {
			continue
		}
		account, ok := accountsByID[util.Clean(item["owner_id"])]
		if !ok {
			continue
		}
		item["username"] = account.Username
		item["owner_name"] = account.DisplayName()
		item["enabled"] = account.Enabled
		if account.Role == AuthRoleUser {
			item["role"] = AuthRoleUser
			applyManagedRoleToAuthItem(item, roleForAccountLocked(s.roles, account))
			continue
		}
		item["role"] = AuthRoleAdmin
		item["role_id"] = AuthRoleAdmin
		item["role_name"] = "管理员"
		applyPermissionSet(item, DefaultPermissionSetForRole(AuthRoleAdmin))
	}
}

func (s *AuthService) applyRoleToAuthItem(item map[string]any, roleID string) {
	if util.Clean(item["role"]) != AuthRoleUser {
		return
	}
	role, ok := managedRoleByIDLocked(s.roles, roleID)
	if !ok {
		role, _ = managedRoleByIDLocked(s.roles, DefaultManagedRoleID)
	}
	applyManagedRoleToAuthItem(item, role)
}

func authItemUsesManagedRole(item map[string]any) bool {
	return util.Clean(item["role"]) == AuthRoleUser
}

func newAuthItem(role, name string, owner AuthOwner, raw string) map[string]any {
	role = normalizeAuthRole(role)
	owner = normalizeAuthOwner(owner)
	name = util.Clean(name)
	if name == "" {
		name = defaultSessionName()
	}
	provider := owner.Provider
	if provider == "" {
		provider = AuthProviderLocal
	}
	now := time.Now().UTC()
	item := map[string]any{
		"id":            util.NewHex(12),
		"name":          name,
		"role":          role,
		"kind":          AuthKindSession,
		"provider":      provider,
		"owner_id":      owner.ID,
		"owner_name":    owner.Name,
		"linuxdo_level": owner.LinuxDoLevel,
		"key_hash":      util.SHA256Hex(raw),
		"enabled":       true,
		"created_at":    now.Format(time.RFC3339Nano),
		"last_used_at":  nil,
	}
	item["expires_at"] = now.Add(AuthSessionLifetime).Format(time.RFC3339Nano)
	applyPermissionSet(item, DefaultPermissionSetForRole(role))
	return item
}

func normalizeAuthItem(raw map[string]any) map[string]any {
	role := normalizeAuthRole(util.Clean(raw["role"]))
	if role == "" || util.Clean(raw["kind"]) != AuthKindSession {
		return nil
	}
	key := util.Clean(raw["key"])
	hash := util.Clean(raw["key_hash"])
	if hash == "" {
		return nil
	}
	if key != "" && util.SHA256Hex(key) != hash {
		return nil
	}
	id := util.Clean(raw["id"])
	if id == "" {
		id = util.NewHex(12)
	}
	name := util.Clean(raw["name"])
	if name == "" {
		name = defaultSessionName()
	}
	owner := AuthOwner{
		ID:           util.Clean(raw["owner_id"]),
		Name:         util.Clean(raw["owner_name"]),
		Provider:     normalizeAuthProvider(util.Clean(raw["provider"])),
		LinuxDoLevel: util.Clean(raw["linuxdo_level"]),
	}
	if owner.Provider == "" {
		owner.Provider = AuthProviderLocal
	}
	created := util.Clean(raw["created_at"])
	if created == "" {
		created = util.NowISO()
	}
	lastUsed := raw["last_used_at"]
	if util.Clean(lastUsed) == "" {
		lastUsed = nil
	}
	out := map[string]any{
		"id":            id,
		"username":      util.Clean(raw["username"]),
		"name":          name,
		"role":          role,
		"kind":          AuthKindSession,
		"provider":      owner.Provider,
		"owner_id":      owner.ID,
		"owner_name":    owner.Name,
		"linuxdo_level": owner.LinuxDoLevel,
		"key_hash":      hash,
		"enabled":       util.ToBool(util.ValueOr(raw["enabled"], true)),
		"created_at":    created,
		"last_used_at":  lastUsed,
	}
	expiresAt := util.Clean(raw["expires_at"])
	if expiresAt == "" {
		createdAt, err := time.Parse(time.RFC3339Nano, created)
		if err != nil {
			return nil
		}
		expiresAt = createdAt.Add(AuthSessionLifetime).Format(time.RFC3339Nano)
	}
	if _, err := time.Parse(time.RFC3339Nano, expiresAt); err != nil {
		return nil
	}
	out["expires_at"] = expiresAt
	out["sso_reference"] = util.Clean(raw["sso_reference"])
	out["sso_issuer"] = util.Clean(raw["sso_issuer"])
	if role == AuthRoleUser {
		roleID := util.Clean(raw["role_id"])
		if roleID == "" {
			roleID = DefaultManagedRoleID
		}
		out["role_id"] = roleID
		if roleName := util.Clean(raw["role_name"]); roleName != "" {
			out["role_name"] = roleName
		}
	} else if role == AuthRoleAdmin {
		out["role_id"] = AuthRoleAdmin
		out["role_name"] = "管理员"
	}
	permissions := DefaultPermissionSetForRole(role)
	if _, ok := raw["menu_paths"]; ok {
		permissions.MenuPaths = NormalizeMenuPermissions(util.AsStringSlice(raw["menu_paths"]))
	}
	if _, ok := raw["api_permissions"]; ok {
		permissions.APIPermissions = NormalizeAPIPermissions(util.AsStringSlice(raw["api_permissions"]))
	}
	permissions.DisabledModules = util.AsStringSlice(raw["disabled_modules"])
	applyPermissionSet(out, permissions)
	if updated := util.Clean(raw["updated_at"]); updated != "" {
		out["updated_at"] = updated
	}
	return out
}

func identityForAuthItem(item map[string]any) *Identity {
	credentialID := util.Clean(item["id"])
	credentialName := util.Clean(item["name"])
	ownerID := util.Clean(item["owner_id"])
	ownerName := util.Clean(item["owner_name"])
	id := ownerID
	if id == "" {
		id = credentialID
	}
	name := ownerName
	if name == "" {
		name = credentialName
	}
	permissions := authItemPermissions(item)
	return &Identity{
		SSOReference:    util.Clean(item["sso_reference"]),
		SSOIssuer:       util.Clean(item["sso_issuer"]),
		ID:              id,
		Username:        util.Clean(item["username"]),
		Name:            name,
		Role:            util.Clean(item["role"]),
		RoleID:          util.Clean(item["role_id"]),
		RoleName:        util.Clean(item["role_name"]),
		Provider:        util.Clean(item["provider"]),
		OwnerID:         ownerID,
		CredentialID:    credentialID,
		CredentialName:  credentialName,
		Kind:            util.Clean(item["kind"]),
		MenuPaths:       permissions.MenuPaths,
		APIPermissions:  permissions.APIPermissions,
		DisabledModules: permissions.DisabledModules,
	}
}

func authItemPermissions(item map[string]any) PermissionSet {
	return PermissionSet{
		DisabledModules: util.AsStringSlice(item["disabled_modules"]),
		MenuPaths:       NormalizeMenuPermissions(util.AsStringSlice(item["menu_paths"])),
		APIPermissions:  NormalizeAPIPermissions(util.AsStringSlice(item["api_permissions"])),
	}
}

func applyPermissionSet(item map[string]any, permissions PermissionSet) {
	item["menu_paths"] = append([]string(nil), NormalizeMenuPermissions(permissions.MenuPaths)...)
	item["disabled_modules"] = append([]string{}, permissions.DisabledModules...)
	item["api_permissions"] = append([]string(nil), NormalizeAPIPermissions(permissions.APIPermissions)...)
}

func listManagedAuthUsersLocked(items []map[string]any, roles []ManagedRole, accounts []PasswordAccount) []map[string]any {
	byID := map[string]map[string]any{}
	for _, account := range accounts {
		if account.Role != AuthRoleUser || account.ID == "" {
			continue
		}
		byID[account.ID] = managedAuthUserForAccount(account, roles)
	}
	for _, item := range items {
		id := managedAuthUserID(item)
		if id == "" {
			continue
		}
		user := byID[id]
		if user == nil {
			user = managedAuthUserForItem(item, roles)
			byID[id] = user
		}
		mergeManagedAuthUser(user, item)
	}
	out := make([]map[string]any, 0, len(byID))
	for _, user := range byID {
		out = append(out, user)
	}
	sort.SliceStable(out, func(i, j int) bool {
		leftLast := util.Clean(out[i]["last_used_at"])
		rightLast := util.Clean(out[j]["last_used_at"])
		if leftLast != rightLast {
			return leftLast > rightLast
		}
		leftCreated := util.Clean(out[i]["created_at"])
		rightCreated := util.Clean(out[j]["created_at"])
		if leftCreated != rightCreated {
			return leftCreated > rightCreated
		}
		return util.Clean(out[i]["name"]) < util.Clean(out[j]["name"])
	})
	return out
}

func managedAuthUserForItem(item map[string]any, roles []ManagedRole) map[string]any {
	id := managedAuthUserID(item)
	return map[string]any{
		"id":               id,
		"name":             managedAuthUserName(item),
		"role":             AuthRoleUser,
		"role_id":          DefaultManagedRoleID,
		"role_name":        managedRoleName(roles, DefaultManagedRoleID),
		"provider":         util.Clean(item["provider"]),
		"owner_id":         util.Clean(item["owner_id"]),
		"owner_name":       util.Clean(item["owner_name"]),
		"linuxdo_level":    util.Clean(item["linuxdo_level"]),
		"enabled":          false,
		"has_session":      false,
		"session_id":       "",
		"session_name":     "",
		"credential_count": 0,
		"created_at":       nil,
		"last_used_at":     nil,
		"updated_at":       nil,
		"menu_paths":       []string{},
		"api_permissions":  []string{},
	}
}

func managedAuthUserForAccount(account PasswordAccount, roles []ManagedRole) map[string]any {
	roleID := account.ManagedRoleID()
	roleName := managedRoleName(roles, roleID)
	permissions := DefaultPermissionSetForRole(AuthRoleUser)
	if role, ok := managedRoleByIDLocked(roles, roleID); ok {
		permissions = role.PermissionSet()
	}
	return map[string]any{
		"id":               account.ID,
		"username":         account.Username,
		"name":             account.DisplayName(),
		"role":             AuthRoleUser,
		"role_id":          roleID,
		"role_name":        roleName,
		"provider":         AuthProviderLocal,
		"owner_id":         account.ID,
		"owner_name":       account.DisplayName(),
		"linuxdo_level":    "",
		"enabled":          account.Enabled,
		"has_session":      false,
		"session_id":       "",
		"session_name":     "",
		"credential_count": 0,
		"created_at":       account.CreatedAt,
		"last_used_at":     account.LastLoginAt,
		"updated_at":       account.UpdatedAt,
		"menu_paths":       append([]string(nil), permissions.MenuPaths...),
		"api_permissions":  append([]string(nil), permissions.APIPermissions...),
	}
}

func managedAuthUserByIDLocked(items []map[string]any, roles []ManagedRole, accounts []PasswordAccount, id string) map[string]any {
	id = util.Clean(id)
	if id == "" {
		return nil
	}
	var user map[string]any
	if account, ok := passwordAccountByIDLocked(accounts, id); ok && account.Role == AuthRoleUser && account.ID != "" {
		user = managedAuthUserForAccount(account, roles)
	}
	for _, item := range items {
		if managedAuthUserID(item) != id {
			continue
		}
		if user == nil {
			user = managedAuthUserForItem(item, roles)
		}
		mergeManagedAuthUser(user, item)
	}
	return user
}

func managedAuthUserID(item map[string]any) string {
	if util.Clean(item["role"]) != AuthRoleUser {
		return ""
	}
	if ownerID := util.Clean(item["owner_id"]); ownerID != "" {
		return ownerID
	}
	return ""
}

func managedAuthUserName(item map[string]any) string {
	if name := util.Clean(item["owner_name"]); name != "" {
		return name
	}
	if name := util.Clean(item["name"]); name != "" {
		return name
	}
	return "普通用户"
}

func mergeManagedAuthUser(user, item map[string]any) {
	provider := normalizeAuthProvider(util.Clean(item["provider"]))
	if provider == AuthProviderLinuxDo || util.Clean(user["provider"]) == "" {
		user["provider"] = provider
	}
	if ownerID := util.Clean(item["owner_id"]); ownerID != "" {
		user["owner_id"] = ownerID
	}
	if username := util.Clean(item["username"]); username != "" {
		user["username"] = username
	}
	if ownerName := util.Clean(item["owner_name"]); ownerName != "" {
		user["owner_name"] = ownerName
		user["name"] = ownerName
	} else if util.Clean(user["name"]) == "" {
		user["name"] = managedAuthUserName(item)
	}
	if linuxDoLevel := util.Clean(item["linuxdo_level"]); linuxDoLevel != "" {
		user["linuxdo_level"] = linuxDoLevel
	}
	if roleID := managedAuthRoleID(item); roleID != "" {
		user["role_id"] = roleID
	}
	if roleName := util.Clean(item["role_name"]); roleName != "" {
		user["role_name"] = roleName
	}
	if util.ToBool(util.ValueOr(item["enabled"], true)) {
		user["enabled"] = true
	}
	permissions := authItemPermissions(item)
	if len(permissions.MenuPaths) > 0 || len(util.AsStringSlice(user["menu_paths"])) == 0 {
		user["menu_paths"] = append([]string(nil), permissions.MenuPaths...)
	}
	if len(permissions.APIPermissions) > 0 || len(util.AsStringSlice(user["api_permissions"])) == 0 {
		user["api_permissions"] = append([]string(nil), permissions.APIPermissions...)
	}
	activeSession := util.Clean(item["kind"]) == AuthKindSession && !authSessionExpired(item, time.Now().UTC())
	if activeSession {
		user["credential_count"] = util.ToInt(user["credential_count"], 0) + 1
	}
	if created := util.Clean(item["created_at"]); created != "" {
		current := util.Clean(user["created_at"])
		if current == "" || created < current {
			user["created_at"] = created
		}
	}
	if lastUsed := util.Clean(item["last_used_at"]); lastUsed != "" {
		current := util.Clean(user["last_used_at"])
		if current == "" || lastUsed > current {
			user["last_used_at"] = lastUsed
		}
	}
	if updated := util.Clean(item["updated_at"]); updated != "" {
		current := util.Clean(user["updated_at"])
		if current == "" || updated > current {
			user["updated_at"] = updated
		}
	}
	if activeSession {
		user["has_session"] = true
		if util.Clean(user["session_id"]) == "" {
			user["session_id"] = util.Clean(item["id"])
			user["session_name"] = util.Clean(item["name"])
		}
	}
}

func managedAuthRoleID(item map[string]any) string {
	if util.Clean(item["role"]) != AuthRoleUser {
		return ""
	}
	roleID := util.Clean(item["role_id"])
	if roleID == "" {
		return DefaultManagedRoleID
	}
	return roleID
}

func managedAuthRoleIDLocked(items []map[string]any, accounts []PasswordAccount, id string) (string, bool) {
	id = util.Clean(id)
	if id == "" {
		return "", false
	}
	if account, ok := passwordAccountByIDLocked(accounts, id); ok && account.Role == AuthRoleUser {
		return account.ManagedRoleID(), true
	}
	for _, item := range items {
		if managedAuthUserID(item) == id {
			return managedAuthRoleID(item), true
		}
	}
	return "", false
}

func normalizeManagedRoles(raw any) []ManagedRole {
	items := util.AsMapSlice(raw)
	if obj, ok := raw.(map[string]any); ok {
		items = util.AsMapSlice(obj["items"])
	}
	roles := make([]ManagedRole, 0, len(items)+1)
	for _, item := range items {
		role := normalizeManagedRole(item)
		if role.ID == "" {
			continue
		}
		roles = append(roles, role)
	}
	roles = mergeDefaultManagedRole(roles)
	sortManagedRoles(roles)
	return roles
}

func normalizeManagedRole(raw map[string]any) ManagedRole {
	id := util.Clean(raw["id"])
	name := util.Clean(raw["name"])
	if id == "" || name == "" {
		return ManagedRole{}
	}
	return ManagedRole{
		ID:              id,
		Name:            name,
		Description:     util.Clean(raw["description"]),
		Builtin:         util.ToBool(raw["builtin"]) && id == DefaultManagedRoleID,
		MenuPaths:       NormalizeMenuPermissions(util.AsStringSlice(raw["menu_paths"])),
		APIPermissions:  NormalizeAPIPermissions(util.AsStringSlice(raw["api_permissions"])),
		DisabledModules: util.AsStringSlice(raw["disabled_modules"]),
		CreatedAt:       util.Clean(raw["created_at"]),
		UpdatedAt:       util.Clean(raw["updated_at"]),
	}
}

func mergeDefaultManagedRole(roles []ManagedRole) []ManagedRole {
	defaultRole := defaultManagedRole()
	out := make([]ManagedRole, 0, len(roles)+1)
	seenDefault := false
	seen := map[string]struct{}{}
	for _, role := range roles {
		if _, ok := seen[role.ID]; ok {
			continue
		}
		seen[role.ID] = struct{}{}
		if role.ID == DefaultManagedRoleID {
			role.Builtin = true
			if role.Name == "" {
				role.Name = defaultRole.Name
			}
			if role.Description == "" {
				role.Description = defaultRole.Description
			}
			out = append(out, role)
			seenDefault = true
			continue
		}
		role.Builtin = false
		out = append(out, role)
	}
	if !seenDefault {
		out = append(out, defaultRole)
	}
	return out
}

func defaultManagedRole() ManagedRole {
	permissions := DefaultPermissionSetForRole(AuthRoleUser)
	return ManagedRole{
		ID:              DefaultManagedRoleID,
		Name:            "普通用户",
		Description:     "默认用户角色，适合基础创作和个人资产管理。",
		Builtin:         true,
		MenuPaths:       permissions.MenuPaths,
		APIPermissions:  permissions.APIPermissions,
		DisabledModules: permissions.DisabledModules,
	}
}

func sortManagedRoles(roles []ManagedRole) {
	sort.SliceStable(roles, func(i, j int) bool {
		if roles[i].Builtin != roles[j].Builtin {
			return roles[i].Builtin
		}
		if roles[i].Name != roles[j].Name {
			return roles[i].Name < roles[j].Name
		}
		return roles[i].ID < roles[j].ID
	})
}

func managedRoleByIDLocked(roles []ManagedRole, id string) (ManagedRole, bool) {
	id = util.Clean(id)
	if id == "" {
		id = DefaultManagedRoleID
	}
	for _, role := range roles {
		if role.ID == id {
			return role, true
		}
	}
	return ManagedRole{}, false
}

func managedRoleName(roles []ManagedRole, id string) string {
	if role, ok := managedRoleByIDLocked(roles, id); ok {
		return role.Name
	}
	return defaultManagedRole().Name
}

func managedRoleNameExistsLocked(roles []ManagedRole, exceptID, name string) bool {
	name = strings.TrimSpace(name)
	if name == "" {
		return false
	}
	for _, role := range roles {
		if role.ID != exceptID && strings.EqualFold(role.Name, name) {
			return true
		}
	}
	return false
}

func applyManagedRoleToAuthItem(item map[string]any, role ManagedRole) {
	if util.Clean(item["role"]) != AuthRoleUser || role.ID == "" {
		return
	}
	item["role_id"] = role.ID
	item["role_name"] = role.Name
	applyPermissionSet(item, role.PermissionSet())
}

func managedRoleUserCountsLocked(items []map[string]any, accounts []PasswordAccount) map[string]int {
	seenUsers := map[string]struct{}{}
	counts := map[string]int{}
	for _, account := range accounts {
		if account.Role != AuthRoleUser || account.ID == "" {
			continue
		}
		key := account.ID + "\x00" + account.ManagedRoleID()
		if _, ok := seenUsers[key]; ok {
			continue
		}
		seenUsers[key] = struct{}{}
		counts[account.ManagedRoleID()]++
	}
	for _, item := range items {
		userID := managedAuthUserID(item)
		if userID == "" {
			continue
		}
		key := userID + "\x00" + managedAuthRoleID(item)
		if _, ok := seenUsers[key]; ok {
			continue
		}
		seenUsers[key] = struct{}{}
		counts[managedAuthRoleID(item)]++
	}
	return counts
}

func publicManagedRolesLocked(roles []ManagedRole, items []map[string]any, accounts []PasswordAccount) []map[string]any {
	counts := managedRoleUserCountsLocked(items, accounts)
	out := make([]map[string]any, 0, len(roles))
	for _, role := range roles {
		out = append(out, publicManagedRole(role, counts[role.ID]))
	}
	return out
}

func publicManagedRole(role ManagedRole, userCount int) map[string]any {
	return map[string]any{
		"id":               role.ID,
		"name":             role.Name,
		"description":      role.Description,
		"builtin":          role.Builtin,
		"user_count":       userCount,
		"created_at":       role.CreatedAt,
		"updated_at":       role.UpdatedAt,
		"menu_paths":       append([]string(nil), role.PermissionSet().MenuPaths...),
		"api_permissions":  append([]string(nil), role.PermissionSet().APIPermissions...),
		"disabled_modules": append([]string{}, role.DisabledModules...),
	}
}

func storedManagedRole(role ManagedRole) map[string]any {
	return map[string]any{
		"id":               role.ID,
		"name":             role.Name,
		"description":      role.Description,
		"builtin":          role.Builtin,
		"created_at":       role.CreatedAt,
		"updated_at":       role.UpdatedAt,
		"menu_paths":       append([]string(nil), role.PermissionSet().MenuPaths...),
		"api_permissions":  append([]string(nil), role.PermissionSet().APIPermissions...),
		"disabled_modules": append([]string{}, role.DisabledModules...),
	}
}

func normalizeAuthRole(role string) string {
	switch role {
	case AuthRoleAdmin, AuthRoleUser:
		return role
	default:
		return ""
	}
}

func normalizeAuthProvider(provider string) string {
	switch provider {
	case "", AuthProviderLocal:
		return AuthProviderLocal
	case AuthProviderLinuxDo:
		return AuthProviderLinuxDo
	default:
		return provider
	}
}

func normalizeAuthOwner(owner AuthOwner) AuthOwner {
	owner.ID = util.Clean(owner.ID)
	owner.Name = util.Clean(owner.Name)
	owner.Provider = normalizeAuthProvider(util.Clean(owner.Provider))
	owner.LinuxDoLevel = util.Clean(owner.LinuxDoLevel)
	if owner.ID == "" {
		owner.Provider = AuthProviderLocal
		owner.LinuxDoLevel = ""
	}
	if owner.Provider != AuthProviderLinuxDo {
		owner.LinuxDoLevel = ""
	}
	return owner
}

func defaultSessionName() string {
	return "登录会话"
}

func errAuthOwnerRequired() error {
	return authError("owner_id is required")
}

type authError string

func (e authError) Error() string {
	return string(e)
}

// applySSOBinding makes source-session revocation enforceable after restarts.
func applySSOBinding(item map[string]any, user NewAPIUser) {
	delete(item, "sso_reference")
	delete(item, "sso_issuer")
	if user.SSOReference != "" {
		item["sso_reference"] = user.SSOReference
		item["sso_issuer"] = user.SSOIssuer
		expiry := min(user.SSOExpiresAt, time.Now().Add(AuthSessionLifetime).Unix())
		item["expires_at"] = time.Unix(expiry, 0).UTC().Format(time.RFC3339Nano)
	}
}
