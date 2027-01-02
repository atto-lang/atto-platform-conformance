// The guest driver receives source and profile flags, never expected values.
async function execute(compiler, inputs, browser) {
    const rows = [];
    for (const [source, options] of inputs) {
        let code;
        try {
            code = compiler.compileAttachedStruct(source, options);
        } catch (error) {
            if (!error.message.startsWith('E_ATTACHED_STRUCT: ')) throw error;
            rows.push(['reject',error.message.slice('E_ATTACHED_STRUCT: '.length)]);
            continue;
        }
        if (code !== compiler.compileAttachedStruct(source, options)) throw Error('unstable output');
        const url = browser
            ? URL.createObjectURL(new Blob([code], {type:'text/javascript'}))
            : 'data:text/javascript;base64,' + Buffer.from(code).toString('base64') + '#' + rows.length;
        try {
            const value = (await import(url)).main();
            if (typeof value !== 'bigint') throw Error('expected checked i64 result');
            rows.push(['return',String(value)]);
        } finally {
            if (browser) URL.revokeObjectURL(url);
        }
    }
    return rows;
}

if (typeof window === 'undefined') {
    const {pathToFileURL} = await import('node:url');
    const {readFileSync} = await import('node:fs');
    const compiler = await import(pathToFileURL(process.argv[2]));
    console.log(JSON.stringify(await execute(compiler, JSON.parse(readFileSync(0,'utf8')), false)));
} else {
    let result;
    try {
        const compiler = await import('./attached-struct-v1.mjs');
        const inputs = await (await fetch('./inputs')).json();
        result = await execute(compiler, inputs, true);
    } catch (error) {
        result = {error:String(error)};
    }
    await fetch('./result',{method:'POST',body:JSON.stringify(result)});
}
