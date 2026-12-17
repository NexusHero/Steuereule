# Overlay only Docker Hub image names. Do not copy environment or service configuration.
# Digest-pinned pulls in Compose can hit Hub directly despite a daemon mirror.
def hub_path:
  sub("^(docker[.]io|index[.]docker[.]io)/"; "")
  | if contains("/") then select(split("/")[0] | test("[.:]|^localhost$") | not)
    else "library/" + . end;

{services: (.services | with_entries(
  select(.value.image != null)
  | (.value.image | hub_path) as $path
  | .value = {image: ("mirror.gcr.io/" + $path)}
))}
