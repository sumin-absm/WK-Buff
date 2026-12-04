DIR=`dirname $(realpath $0)`

echo "cleaning"
set -x
rm -rf \
    ${DIR}/../node_modules \
    ${DIR}/../dist \
    ${DIR}/../out \
    ${DIR}/../unpackasar
set +x
