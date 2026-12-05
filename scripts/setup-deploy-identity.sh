#!/usr/bin/env bash
# =============================================================================
# Deploy identity setup for GitHub Actions -> Microsoft Fabric (Rayfin)
# =============================================================================
#
# Sets up everything .github/workflows/deploy.yml and deploy-preview.yml need to
# deploy this app from GitHub Actions without a stored secret, for one GitHub
# environment (docs/DEPLOYMENT.md explains the whole flow):
#
#   1. A user-assigned managed identity in an Azure resource group you choose.
#      It gets no Azure role assignments; it only talks to Fabric.
#   2. A federated credential that trusts GitHub's OIDC tokens for that
#      repository's environment, and nothing else. The subject format is read
#      from GitHub (bcgov repositories use immutable, ID-based subjects).
#   3. Optional: membership of the security group that the Fabric tenant
#      setting "Service principals can call Fabric public APIs" is scoped to.
#   4. A role for the identity in the target Fabric workspace (Contributor by
#      default), through the Fabric REST API.
#   5. Optional, on by default: the GitHub environment, its required
#      reviewers (kept as they are unless you pass --reviewer), deployments
#      only from `main` (and pull requests with --allow-pull-requests), and the
#      secrets and variables the workflows read.
#
# IMPORTANT: only the identity that CREATES a Rayfin app can deploy to it, and
# Fabric can't move a Rayfin app to another identity. Point --item-name at a
# new app name: the identity's first deployment creates that app. An app a
# person created from a workstation can never be deployed by this identity.
#
# Every step checks what already exists first, so the script can be re-run
# after fixing a failure. Run it once per environment (test, production).
#
# Prerequisites
#   - Bash (Git Bash or WSL on Windows), Azure CLI (`az login`), and GitHub CLI
#     (`gh auth login`) unless you pass --skip-github.
#   - Azure: permission to create a managed identity in the resource group
#     (for example Contributor or Managed Identity Contributor on it).
#   - Fabric: Member or Admin in the target workspace.
#   - GitHub: admin on the repository (for the environment and its secrets).
#   - Security group (only with --fabric-group): owner of that group.
#
# Not checked here, because reading it needs a Fabric administrator:
#   - The tenant setting "Service principals can call Fabric public APIs"
#     (formerly "Service principals can use Fabric APIs") must be on, for the
#     whole organization or for a security group containing the identity.
#     Workspace access alone isn't enough. It's on by default for new tenants,
#     so it may already be on; a preview run of the workflow shows it.
#
# Examples
#   # Preview everything for the test environment (changes nothing)
#   scripts/setup-deploy-identity.sh -g my-rg -n rayfin-deploy-test \
#     -e test -w <fabric-workspace-id> --dry-run
#
#   # Set it up for a new app the identity will create, previews on pull requests
#   scripts/setup-deploy-identity.sh -g my-rg -n rayfin-deploy-test \
#     -e test -w <fabric-workspace-id> --item-name <new-app-name> \
#     --allow-pull-requests
#
#   # Production, with two required reviewers
#   scripts/setup-deploy-identity.sh -g my-rg -n rayfin-deploy-prod \
#     -e production -w <fabric-workspace-id> --reviewer alice --reviewer bob
# =============================================================================

set -euo pipefail

# --- Output ------------------------------------------------------------------
if [[ -t 1 ]]; then
  RED=$'\033[0;31m'; GREEN=$'\033[0;32m'; YELLOW=$'\033[1;33m'; BLUE=$'\033[0;34m'; NC=$'\033[0m'
else
  RED=''; GREEN=''; YELLOW=''; BLUE=''; NC=''
fi
log_info()    { printf '%s[INFO]%s %s\n' "$BLUE" "$NC" "$*"; }
log_success() { printf '%s[DONE]%s %s\n' "$GREEN" "$NC" "$*"; }
log_warning() { printf '%s[WARN]%s %s\n' "$YELLOW" "$NC" "$*" >&2; }
log_error()   { printf '%s[ERROR]%s %s\n' "$RED" "$NC" "$*" >&2; }
die()         { log_error "$*"; exit 1; }

usage() {
  cat <<EOF
Usage: $0 -g <resource-group> -n <identity-name> -e <environment> -w <fabric-workspace-id> [options]

Required:
  -g, --resource-group <name>   Azure resource group for the managed identity
  -n, --identity-name <name>    Managed identity name (for example rayfin-deploy-test)
  -e, --environment <name>      GitHub environment: test or production
  -w, --workspace-id <uuid>     Fabric workspace the app deploys to

Options:
  -s, --subscription-id <uuid>  Azure subscription (default: current az context)
  -r, --github-repo <owner/repo> Repository (default: bcgov/eo-dmi-fabric-rayfin)
      --workspace-role <role>   Fabric workspace role: Contributor (default), Member or Admin
      --fabric-group <group>    Security group used by the Fabric tenant setting
                                "Service principals can call Fabric public APIs"; the
                                identity is added to it (you must own the group)
      --reviewer <login>        Required reviewer for the GitHub environment;
                                repeatable. Default: keep the environment's
                                current reviewers, or you for a new environment
      --item-name <name>        Sets FABRIC_ITEM_NAME, the app the workflows
                                deploy. Use a name the identity creates on its
                                first deployment (see IMPORTANT above)
      --app-url <url>           Sets APP_URL, the hosted app's address, after the
                                first deployment (keeps its sign-in origin and
                                drives the header report)
      --allow-pull-requests     Also let pull request runs (refs/pull/*/merge) use
                                the environment, for .github/workflows/deploy-preview.yml
      --skip-github             Don't create the GitHub environment or its secrets
      --dry-run                 Show what would change, change nothing
  -h, --help                    Show this help
EOF
}

# --- Arguments ---------------------------------------------------------------
RESOURCE_GROUP=''; IDENTITY_NAME=''; ENVIRONMENT=''; WORKSPACE_ID=''
SUBSCRIPTION_ID=''; GITHUB_REPO='bcgov/eo-dmi-fabric-rayfin'; WORKSPACE_ROLE='Contributor'
FABRIC_GROUP=''; ITEM_NAME=''; APP_URL=''; SKIP_GITHUB=false; DRY_RUN=false; ALLOW_PULL_REQUESTS=false
REVIEWERS=()

need_value() { [[ $# -ge 2 && -n "$2" && "$2" != -* ]] || die "$1 needs a value."; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    -g|--resource-group)  need_value "$@"; RESOURCE_GROUP="$2"; shift 2 ;;
    -n|--identity-name)   need_value "$@"; IDENTITY_NAME="$2"; shift 2 ;;
    -e|--environment)     need_value "$@"; ENVIRONMENT="$2"; shift 2 ;;
    -w|--workspace-id)    need_value "$@"; WORKSPACE_ID="$2"; shift 2 ;;
    -s|--subscription-id) need_value "$@"; SUBSCRIPTION_ID="$2"; shift 2 ;;
    -r|--github-repo)     need_value "$@"; GITHUB_REPO="$2"; shift 2 ;;
    --workspace-role)     need_value "$@"; WORKSPACE_ROLE="$2"; shift 2 ;;
    --fabric-group)       need_value "$@"; FABRIC_GROUP="$2"; shift 2 ;;
    --reviewer)           need_value "$@"; REVIEWERS+=("$2"); shift 2 ;;
    --item-name)          need_value "$@"; ITEM_NAME="$2"; shift 2 ;;
    --app-url)            need_value "$@"; APP_URL="$2"; shift 2 ;;
    --allow-pull-requests) ALLOW_PULL_REQUESTS=true; shift ;;
    --skip-github)        SKIP_GITHUB=true; shift ;;
    --dry-run)            DRY_RUN=true; shift ;;
    -h|--help)            usage; exit 0 ;;
    *)                    usage >&2; die "Unknown option: $1" ;;
  esac
done

UUID_RE='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
[[ -n "$RESOURCE_GROUP" && -n "$IDENTITY_NAME" && -n "$ENVIRONMENT" && -n "$WORKSPACE_ID" ]] \
  || { usage >&2; die 'Missing one or more of --resource-group, --identity-name, --environment, --workspace-id.'; }
[[ "$WORKSPACE_ID" =~ $UUID_RE ]] || die "--workspace-id must be a GUID."
[[ -z "$SUBSCRIPTION_ID" || "$SUBSCRIPTION_ID" =~ $UUID_RE ]] || die "--subscription-id must be a GUID."
[[ "$GITHUB_REPO" =~ ^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$ ]] || die "--github-repo must be owner/repository."
[[ "$ENVIRONMENT" =~ ^[A-Za-z0-9._-]+$ ]] || die "--environment may contain only letters, digits, '.', '_' and '-'."
case "$WORKSPACE_ROLE" in
  Contributor|Member) ;;
  Admin) log_warning "Admin lets the identity change workspace access and delete the workspace. Use it only if Contributor isn't enough." ;;
  *) die "--workspace-role must be Contributor, Member or Admin." ;;
esac
case "$ENVIRONMENT" in
  test|production) ;;
  *) log_warning "The deploy workflow offers only 'test' and 'production'; '$ENVIRONMENT' needs a matching choice in it." ;;
esac
[[ -z "$APP_URL" || "$APP_URL" =~ ^https:// ]] || die "--app-url must start with https://"

# GitHub's OIDC token for a job that uses an environment has the subject
# <prefix>:environment:<name>. The prefix is repo:<owner>/<repo> by default, but
# a repository on immutable subjects uses repo:<owner>@<id>/<repo>@<id>;
# resolve_oidc_subject reads the real prefix from GitHub.
OIDC_ISSUER='https://token.actions.githubusercontent.com'
OIDC_AUDIENCE='api://AzureADTokenExchange'
OIDC_SUBJECT="repo:${GITHUB_REPO}:environment:${ENVIRONMENT}"
CREDENTIAL_NAME="github-$(tr -c 'A-Za-z0-9-' '-' <<<"${GITHUB_REPO#*/}-${ENVIRONMENT}" | sed 's/-*$//')"
FABRIC_API='https://api.fabric.microsoft.com'

# --- Helpers -----------------------------------------------------------------
# Strips the carriage returns the Windows Azure CLI adds to tsv output.
az_tsv() { az "$@" --output tsv | tr -d '\r'; }

# Runs a command that changes something, or only prints it with --dry-run.
change() {
  local description="$1"; shift
  if [[ "$DRY_RUN" == true ]]; then
    log_info "[dry-run] $description"
    printf '         '; printf ' %q' "$@"; printf '\n'
    return 0
  fi
  log_info "$description"
  "$@"
}

# Calls the Fabric REST API as the signed-in Azure CLI user.
fabric_api() {
  local method="$1" path="$2"; shift 2
  az rest --method "$method" --url "${FABRIC_API}/v1/${path}" --resource "$FABRIC_API" "$@"
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || die "$1 is not installed. $2"
}

# --- 0. Prerequisites --------------------------------------------------------
check_prerequisites() {
  require_command az 'Install the Azure CLI: https://learn.microsoft.com/cli/azure/install-azure-cli'
  az account show >/dev/null 2>&1 || die 'Not signed in to Azure. Run: az login'
  if [[ -n "$SUBSCRIPTION_ID" ]]; then
    # `az account set` changes the CLI's default for every shell; put it back on exit.
    ORIGINAL_SUBSCRIPTION="$(az_tsv account show --query id)"
    if [[ "$ORIGINAL_SUBSCRIPTION" != "$SUBSCRIPTION_ID" ]]; then
      trap 'az account set --subscription "$ORIGINAL_SUBSCRIPTION" >/dev/null 2>&1 || true' EXIT
      az account set --subscription "$SUBSCRIPTION_ID" || die "Can't switch to subscription $SUBSCRIPTION_ID."
    fi
  fi
  SUBSCRIPTION_ID="$(az_tsv account show --query id)"
  TENANT_ID="$(az_tsv account show --query tenantId)"
  log_info "Azure subscription: $(az_tsv account show --query name) ($SUBSCRIPTION_ID)"

  if [[ "$SKIP_GITHUB" == false ]]; then
    require_command gh 'Install the GitHub CLI (https://cli.github.com/) or pass --skip-github.'
    gh auth status >/dev/null 2>&1 || die 'Not signed in to GitHub. Run: gh auth login (or pass --skip-github).'
    local permission
    permission="$(gh api "repos/${GITHUB_REPO}" --jq '.permissions.admin' 2>/dev/null || echo false)"
    [[ "$permission" == true ]] || die "You need admin on ${GITHUB_REPO} to create its environment, or pass --skip-github."
  fi

  az group show --name "$RESOURCE_GROUP" >/dev/null 2>&1 \
    || die "Resource group '$RESOURCE_GROUP' doesn't exist or you can't read it."
}

# --- 1. Managed identity -----------------------------------------------------
create_identity() {
  if az identity show --name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" >/dev/null 2>&1; then
    log_success "Managed identity '$IDENTITY_NAME' already exists."
  else
    change "Creating managed identity '$IDENTITY_NAME' in '$RESOURCE_GROUP'" \
      az identity create --name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" \
        --tags "purpose=github-actions-fabric-deploy" "github-environment=${ENVIRONMENT}" --output none
  fi
  if [[ "$DRY_RUN" == true ]] && ! az identity show --name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" >/dev/null 2>&1; then
    CLIENT_ID='<client ID after creation>'; PRINCIPAL_ID='<principal ID after creation>'
    return
  fi
  CLIENT_ID="$(az_tsv identity show --name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" --query clientId)"
  PRINCIPAL_ID="$(az_tsv identity show --name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" --query principalId)"
  log_info "Client ID: $CLIENT_ID"
  log_info "Principal (object) ID: $PRINCIPAL_ID"
}

# --- 2. Federated credential -------------------------------------------------
create_federated_credential() {
  local existing
  existing="$(az_tsv identity federated-credential show --name "$CREDENTIAL_NAME" \
    --identity-name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" --query subject 2>/dev/null || true)"
  if [[ "$existing" == "$OIDC_SUBJECT" ]]; then
    log_success "Federated credential '$CREDENTIAL_NAME' already trusts $OIDC_SUBJECT."
    return
  fi
  local action=create
  [[ -n "$existing" ]] && action=update
  change "Federated credential '$CREDENTIAL_NAME' ($action): trusts $OIDC_SUBJECT" \
    az identity federated-credential "$action" --name "$CREDENTIAL_NAME" \
      --identity-name "$IDENTITY_NAME" --resource-group "$RESOURCE_GROUP" \
      --issuer "$OIDC_ISSUER" --subject "$OIDC_SUBJECT" --audiences "$OIDC_AUDIENCE" --output none
}

# --- 3. Security group for the Fabric tenant setting --------------------------
add_to_fabric_group() {
  if [[ -z "$FABRIC_GROUP" ]]; then
    log_warning 'No --fabric-group given. If the tenant setting "Service principals can call Fabric public APIs" is limited to security groups, this identity must be in one of them.'
    return
  fi
  az ad group show --group "$FABRIC_GROUP" >/dev/null 2>&1 || die "Security group '$FABRIC_GROUP' not found, or you can't read it."
  if [[ "$PRINCIPAL_ID" != '<'* ]] \
    && [[ "$(az_tsv ad group member check --group "$FABRIC_GROUP" --member-id "$PRINCIPAL_ID" --query value)" == true ]]; then
    log_success "Identity is already in '$FABRIC_GROUP'."
    return
  fi
  change "Adding the identity to security group '$FABRIC_GROUP'" \
    az ad group member add --group "$FABRIC_GROUP" --member-id "$PRINCIPAL_ID" \
    || die "Couldn't add the identity to '$FABRIC_GROUP'. Only an owner of the group can; ask one to add principal $PRINCIPAL_ID."
}

# --- 4. Fabric workspace role ------------------------------------------------
assign_workspace_role() {
  if [[ "$DRY_RUN" == true && "$PRINCIPAL_ID" == '<'* ]]; then
    change "Granting the identity '$WORKSPACE_ROLE' in Fabric workspace $WORKSPACE_ID" \
      fabric_api post "workspaces/${WORKSPACE_ID}/roleAssignments" --body '{"principal":{"id":"<principal ID>","type":"ServicePrincipal"},"role":"'"$WORKSPACE_ROLE"'"}'
    return
  fi
  fabric_api get "workspaces/${WORKSPACE_ID}" --output none 2>/dev/null \
    || die "Can't read Fabric workspace $WORKSPACE_ID. Check the ID and that you're a Member or Admin there."

  # Find the identity's existing assignment, following continuation pages.
  local url="${FABRIC_API}/v1/workspaces/${WORKSPACE_ID}/roleAssignments" page
  local assignment_id='' current='' next=''
  while [[ -n "$url" && -z "$assignment_id" ]]; do
    # One line: "<assignment id>|<role>|<next page URL>", '-' for a missing value.
    page="$(az_tsv rest --method get --url "$url" --resource "$FABRIC_API" \
      --query "join('|', [(value[?principal.id=='${PRINCIPAL_ID}'] | [0].id) || '-', (value[?principal.id=='${PRINCIPAL_ID}'] | [0].role) || '-', continuationUri || '-'])")" \
      || die "Couldn't read the workspace's role assignments."
    IFS='|' read -r assignment_id current next <<<"$page"
    [[ "$assignment_id" == - ]] && assignment_id=''
    [[ "$current" == - ]] && current=''
    [[ "$next" == - ]] && next=''
    url="$next"
  done

  if [[ "$current" == "$WORKSPACE_ROLE" ]]; then
    log_success "Identity already has '$WORKSPACE_ROLE' in the Fabric workspace."
  elif [[ -n "$assignment_id" ]]; then
    change "Changing the identity's Fabric workspace role from '$current' to '$WORKSPACE_ROLE'" \
      fabric_api patch "workspaces/${WORKSPACE_ID}/roleAssignments/${assignment_id}" \
        --body "{\"role\":\"${WORKSPACE_ROLE}\"}" --output none
  else
    change "Granting the identity '$WORKSPACE_ROLE' in Fabric workspace $WORKSPACE_ID" \
      fabric_api post "workspaces/${WORKSPACE_ID}/roleAssignments" \
        --body "{\"principal\":{\"id\":\"${PRINCIPAL_ID}\",\"type\":\"ServicePrincipal\"},\"role\":\"${WORKSPACE_ROLE}\"}" --output none
  fi
}

# --- 5. GitHub environment and secrets --------------------------------------
configure_github() {
  if [[ "$SKIP_GITHUB" == true ]]; then
    log_warning "Skipped GitHub. Create environment '$ENVIRONMENT' with required reviewers and set its secrets by hand (listed below)."
    return
  fi
  local reviewers_json='' reviewers_label login id
  local environment_api="repos/${GITHUB_REPO}/environments/${ENVIRONMENT}"
  if [[ ${#REVIEWERS[@]} -gt 0 ]]; then
    for login in "${REVIEWERS[@]}"; do
      id="$(gh api "users/${login}" --jq .id 2>/dev/null)" || die "GitHub user '$login' not found."
      reviewers_json+="${reviewers_json:+,}{\"type\":\"User\",\"id\":${id}}"
    done
    reviewers_label="${REVIEWERS[*]}"
  elif gh api "$environment_api" --silent 2>/dev/null; then
    # Keep whatever reviewers the environment has now, including none.
    reviewers_json="$(gh api "$environment_api" --jq '[.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[] | {type, id: .reviewer.id} | tojson] | join(",")')"
    reviewers_label="$(gh api "$environment_api" --jq '[.protection_rules[]? | select(.type == "required_reviewers") | .reviewers[] | (.reviewer.login // .reviewer.name)] | if length == 0 then "none, kept as is" else join(" ") + ", kept as is" end')"
  else
    login="$(gh api user --jq .login)"
    reviewers_json="{\"type\":\"User\",\"id\":$(gh api user --jq .id)}"
    reviewers_label="$login (new environment)"
  fi

  # Required reviewers, and deployments only from refs matching a policy (below).
  change "Creating or updating GitHub environment '$ENVIRONMENT' (reviewers: ${reviewers_label})" \
    gh api --method PUT "repos/${GITHUB_REPO}/environments/${ENVIRONMENT}" --silent --input - <<EOF
{"wait_timer":0,"prevent_self_review":false,"reviewers":[${reviewers_json}],"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}
EOF

  # A pull_request run's ref is refs/pull/<number>/merge, which `main` doesn't match.
  local policies pattern
  local patterns=(main)
  [[ "$ALLOW_PULL_REQUESTS" == true ]] && patterns+=('refs/pull/*/merge')
  policies="$(gh api "repos/${GITHUB_REPO}/environments/${ENVIRONMENT}/deployment-branch-policies" --jq '.branch_policies[].name' 2>/dev/null || true)"
  for pattern in "${patterns[@]}"; do
    if grep -qxF "$pattern" <<<"$policies"; then
      log_success "Environment '$ENVIRONMENT' already allows $pattern."
    else
      change "Allowing '$ENVIRONMENT' to be used from $pattern" \
        gh api --method POST "repos/${GITHUB_REPO}/environments/${ENVIRONMENT}/deployment-branch-policies" \
          -f "name=${pattern}" -f type=branch --silent
    fi
  done

  # Secrets, not variables: they aren't credentials, but GitHub prints a step's
  # variables in the public log and masks secrets everywhere.
  set_secret AZURE_CLIENT_ID "$CLIENT_ID"
  set_secret AZURE_TENANT_ID "$TENANT_ID"
  set_secret FABRIC_WORKSPACE_ID "$WORKSPACE_ID"
  [[ -n "$APP_URL" ]] && set_secret APP_URL "$APP_URL"
  if [[ -n "$ITEM_NAME" ]]; then
    set_variable FABRIC_ITEM_NAME "$ITEM_NAME"
  elif ! gh variable list --env "$ENVIRONMENT" --repo "$GITHUB_REPO" --json name --jq '.[].name' 2>/dev/null | grep -qx FABRIC_ITEM_NAME; then
    log_warning "No --item-name given and environment '$ENVIRONMENT' has no FABRIC_ITEM_NAME; the workflows stop until it's set."
  fi

  # Earlier versions of this script stored the identifiers as variables.
  local existing name
  existing="$(gh variable list --env "$ENVIRONMENT" --repo "$GITHUB_REPO" --json name --jq '.[].name' 2>/dev/null || true)"
  for name in AZURE_CLIENT_ID AZURE_TENANT_ID FABRIC_WORKSPACE_ID APP_URL; do
    if grep -qx "$name" <<<"$existing"; then
      change "Removing variable $name from environment '$ENVIRONMENT' (now a secret)" \
        gh variable delete "$name" --env "$ENVIRONMENT" --repo "$GITHUB_REPO"
    fi
  done
  return 0
}

set_secret() {
  change "Setting secret $1 on environment '$ENVIRONMENT'" \
    gh secret set "$1" --env "$ENVIRONMENT" --repo "$GITHUB_REPO" --body "$2"
}

set_variable() {
  change "Setting variable $1 on environment '$ENVIRONMENT'" \
    gh variable set "$1" --env "$ENVIRONMENT" --repo "$GITHUB_REPO" --body "$2"
}

# --- Summary -----------------------------------------------------------------
summary() {
  cat <<EOF

=============================================================================
$( [[ "$DRY_RUN" == true ]] && echo 'Dry run finished: nothing was changed.' || echo 'Setup finished.' )
=============================================================================
Managed identity : $IDENTITY_NAME (resource group $RESOURCE_GROUP)
Client ID        : $CLIENT_ID
Trusts           : $OIDC_SUBJECT
Fabric workspace : $WORKSPACE_ID (role: $WORKSPACE_ROLE)

GitHub environment '$ENVIRONMENT' secrets:
  AZURE_CLIENT_ID      $CLIENT_ID
  AZURE_TENANT_ID      $TENANT_ID
  FABRIC_WORKSPACE_ID  $WORKSPACE_ID${APP_URL:+
  APP_URL              $APP_URL}${ITEM_NAME:+
and variable:
  FABRIC_ITEM_NAME     $ITEM_NAME}

Next (docs/DEPLOYMENT.md):
  1. If a preview fails with 401 or 403, ask a Fabric administrator whether
     "Service principals can call Fabric public APIs" is on for a group that
     contains this identity$( [[ -n "$FABRIC_GROUP" ]] && echo " ('$FABRIC_GROUP')" ).
  2. Run the Deploy workflow with environment '$ENVIRONMENT', mode 'preview',
     then mode 'deploy'. The first deployment creates the app as this identity.
  3. Set the APP_URL secret to the new app's hosted address (re-run this
     script with --app-url), so later deployments keep its sign-in origin.
EOF
}

# Uses the subject prefix GitHub reports for the repository, which accounts for
# immutable subjects and claim customizations. A credential with the wrong
# subject fails sign-in with AADSTS700213.
resolve_oidc_subject() {
  local prefix=''
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    prefix="$(gh api "repos/${GITHUB_REPO}/actions/oidc/customization/sub" --jq '.sub_claim_prefix // empty' 2>/dev/null || true)"
  fi
  if [[ "$prefix" == repo:* ]]; then
    OIDC_SUBJECT="${prefix}:environment:${ENVIRONMENT}"
  else
    log_warning "Couldn't read ${GITHUB_REPO}'s OIDC subject format from GitHub; assuming the default. If sign-in fails with AADSTS700213, set the credential's subject to the one in the failed run's log."
  fi
  log_info "GitHub OIDC subject: $OIDC_SUBJECT"
}

main() {
  [[ "$DRY_RUN" == true ]] && log_info 'Dry run: reading only, nothing will be changed.'
  check_prerequisites
  resolve_oidc_subject
  create_identity
  create_federated_credential
  add_to_fabric_group
  assign_workspace_role
  configure_github
  summary
}

main
