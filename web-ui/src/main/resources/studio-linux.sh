#!/bin/sh

STUDIO_PATH="$(dirname "$0")"
DOT_STUDIO="$HOME/.studio"

# Make sure the .studio subdirectories exist
mkdir -p "$DOT_STUDIO/agent" "$DOT_STUDIO/db" "$DOT_STUDIO/library"

# Copy agent and metadata JARs
cp "$STUDIO_PATH/agent/studio-agent-${project.version}-jar-with-dependencies.jar" "$DOT_STUDIO/agent/studio-agent.jar"
cp "$STUDIO_PATH/agent/studio-metadata-${project.version}-jar-with-dependencies.jar" "$DOT_STUDIO/agent/studio-metadata.jar"

# The AppImage sets JAVA to the Java it carries. The home directory is given because Java looks for it
# in the user database, which may disagree with the one used above. Arguments go to Java.
exec "${JAVA:-java}" -Duser.home="$HOME" -Dvertx.disableDnsResolver=true -Djava.util.logging.manager=org.apache.logging.log4j.jul.LogManager -Dvertx.logger-delegate-factory-class-name=io.vertx.core.logging.Log4j2LogDelegateFactory -Dfile.encoding=UTF-8 "$@" -cp "$STUDIO_PATH/${project.build.finalName}.jar:$STUDIO_PATH/lib/*:." studio.webui.Studio
