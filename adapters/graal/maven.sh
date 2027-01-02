#!/usr/bin/env bash
# Run the requested Maven goals once. Retry resolution only on a Central 429.
maven() {
  local log settings rc
  log="$(mktemp)"
  settings="$(mktemp)"
  if mvn -B -ntp "$@" 2>&1 | tee "$log"; then
    return 0
  else
    rc=$?
  fi
  grep -Eq 'Could not transfer artifact .*repo.maven.apache.org.*(429|Too Many Requests)' "$log" || return "$rc"
  cat > "$settings" <<'XML'
<settings>
  <mirrors>
    <mirror>
      <id>central-google</id>
      <mirrorOf>central</mirrorOf>
      <url>https://maven-central.storage-download.googleapis.com/maven2</url>
    </mirror>
  </mirrors>
</settings>
XML
  mvn -B -ntp -U -s "$settings" "$@"
}
