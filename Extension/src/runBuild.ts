import * as vscode from 'vscode';
import * as path from 'path';
import { TextEncoder } from 'util';
import * as utils from "./utils";
import * as projectCreation from "./projectCreation";
import * as settingsManagement from "./settingsManagement";

const buildOutputChannel = vscode.window.createOutputChannel("LifeBoatAPI Build");
export const buildLog = buildOutputChannel;

function generateBuildLua(workspace: vscode.Uri, isMC : boolean, context:vscode.ExtensionContext)
{
    let content =  `
--- @diagnostic disable: undefined-global

require("LifeBoatAPI.Tools.Build.Builder")

-- replace newlines
for k,v in pairs(arg) do
    arg[k] = v:gsub("##LBNEWLINE##", "\\n")
end

local luaDocsAddonPath  = LifeBoatAPI.Tools.Filepath:new(arg[1]);
local luaDocsMCPath     = LifeBoatAPI.Tools.Filepath:new(arg[2]);
local outputDir         = LifeBoatAPI.Tools.Filepath:new(arg[3]);
local params            = {
    boilerPlate             = arg[4],
    reduceAllWhitespace     = arg[5] == "true",
    reduceNewlines          = arg[6] == "true",
    removeRedundancies      = arg[7] == "true",
    shortenVariables        = arg[8] == "true",
    shortenGlobals          = arg[9] == "true",
    shortenNumbers          = arg[10]== "true",
    forceNCBoilerplate      = arg[11]== "true",
    forceBoilerplate        = arg[12]== "true",
    shortenStringDuplicates = arg[13]== "true",
    removeComments          = arg[14]== "true",
    skipCombinedFileOutput  = arg[15]== "true"
};
local rootDirs          = {};

for i=15, #arg do
    table.insert(rootDirs, LifeBoatAPI.Tools.Filepath:new(arg[i]));
end

local _builder = LifeBoatAPI.Tools.Builder:new(rootDirs, outputDir, luaDocsMCPath, luaDocsAddonPath)

local combinedText, outText, outFile

if onLBBuildStarted then onLBBuildStarted(_builder, params, LifeBoatAPI.Tools.Filepath:new([[${workspace.fsPath}]])) end
`;

    return vscode.workspace.findFiles(new vscode.RelativePattern(workspace, "**/*.lua"), "**/{_build,out,.vscode,_examples_and_tutorials}/**")
    .then(
        (files) => {
            for(let file of files)
            {
                // turn the relative path into a lua require
                let relativePath = utils.strReplaceAll(file.fsPath, workspace.fsPath, "");
                //relativePath = relativePath.replaceAll(path.extname(relativePath), "");

                if(relativePath.startsWith(path.sep) || relativePath.substr(0,1) === "\\") // remove initial path separator that might be left
                {
                    relativePath = relativePath.substr(1);
                }

                let buildLine = isMC ? `combinedText, outText, outFile = _builder:buildMicrocontroller([[${relativePath}]], LifeBoatAPI.Tools.Filepath:new([[${file.fsPath}]]), params)`
                                     : `combinedText, outText, outFile = _builder:buildAddonScript([[${relativePath}]], LifeBoatAPI.Tools.Filepath:new([[${file.fsPath}]]), params)`;
                content += `\nif onLBBuildFileStarted then onLBBuildFileStarted(_builder, params, LifeBoatAPI.Tools.Filepath:new([[${workspace.fsPath}]]), [[${relativePath}]], LifeBoatAPI.Tools.Filepath:new([[${file.fsPath}]])) end\n`
                         + `\n${buildLine}`
                         + `\nif onLBBuildFileComplete then onLBBuildFileComplete(LifeBoatAPI.Tools.Filepath:new([[${workspace.fsPath}]]), [[${relativePath}]], LifeBoatAPI.Tools.Filepath:new([[${file.fsPath}]]), outFile, combinedText, outText) end\n`;
            }
            return content;
    }).then(
        (content) => {
            return utils.doesFileExist(vscode.Uri.file(workspace.fsPath + "/_build/_buildactions.lua"),
                () => "\nrequire([[_build._buildactions]])" + content,
                () => content
            );
        }
    ).then(
        (content) => content + `\nif onLBBuildComplete then onLBBuildComplete(_builder, params, LifeBoatAPI.Tools.Filepath:new([[${workspace.fsPath}]])) end` 
                             + "\n--- @diagnostic enable: undefined-global\n"
    );
}


export function beginBuild(context:vscode.ExtensionContext)
{
    let workspace = utils.getCurrentWorkspaceFolder();
    if(!workspace || !utils.isStormworksProject(workspace))
    {
        buildLog.appendLine(`[build] skipped: no stormworks workspace folder found`);
        return;
    }

    buildOutputChannel.clear();
    buildLog.appendLine(`[build] starting build for workspace: ${workspace.uri.fsPath}`);

// we build an entire workspace at once, as the majority of the cost is starting up the combiner
    let buildLuaFile = vscode.Uri.file(workspace.uri.fsPath + "/_build/_build.lua");
    let outputDir = workspace.uri.fsPath + "/_build/out/";
    
    let path = settingsManagement.getDebugPaths(context, utils.getCurrentWorkspaceFolder());
    path.push(utils.sanitizeFolderPath(workspace.uri.fsPath) + "?.lua");

    return Promise.resolve(generateBuildLua(workspace.uri, utils.isMicrocontrollerProject(workspace), context))
        .then(
            (buildLua) => vscode.workspace.fs.writeFile(buildLuaFile, new TextEncoder().encode(buildLua))
        ).then(
            () => {

                let minimizerConfig = vscode.workspace.getConfiguration("lifeboatapi.stormworks.minimizer", utils.getCurrentWorkspaceFile());

                // lua-debug only ships x86 runtimes on Windows; on Linux/macOS it's x86_64 only
                let luaArch = process.platform === "win32" ? "x86" : "x86_64";

                let config = {
                    name: "Build Workspace",
                    type: "lua",
                    request: "launch",
                    program: `${buildLuaFile?.fsPath}`,
                    stopOnEntry: false,
                    stopOnThreadEntry: false,
                    // lua-debug 2.x expects "lua53"-style values; "5.3" makes it look for a
                    // nonexistent runtime/<platform>/5.3 directory and fail with "No runtime found"
                    luaVersion: "lua53",
                    luaArch: luaArch,
                    path: path.join(";"),
                    cpath: settingsManagement.getDebugCPaths(context),
                    arg: [
                        context.extension.extensionPath + "/assets/lua/Addon/addon.lua",
                        context.extension.extensionPath + "/assets/lua/MicroController/microcontroller.lua",
                        outputDir,

                        projectCreation.addUserBoilerplate(""),
                        `${minimizerConfig.get("reduceAllWhitespace",       true)}`,
                        `${minimizerConfig.get("reduceNewlines",            true)}`,
                        `${minimizerConfig.get("removeRedundancies",        true)}`,
                        `${minimizerConfig.get("shortenVariables",          true)}`,
                        `${minimizerConfig.get("shortenGlobals",            true)}`,
                        `${minimizerConfig.get("shortenNumbers",            true)}`,
                        `${minimizerConfig.get("forceNCBoilerplate",        false)}`,
                        `${minimizerConfig.get("forceBoilerplate",          false)}`,
                        `${minimizerConfig.get("shortenStringDuplicates",   true)}`,
                        `${minimizerConfig.get("removeComments",            true)}`,
                        `${minimizerConfig.get("skipCombinedFileOutput",    false)}`
                    ]
                };
                // all remaining args are root paths to load scripts from
                const libPaths = settingsManagement.getLibraryPaths(context, utils.getCurrentWorkspaceFolder());
                for(let dir of libPaths)
                {
                    config.arg.push(dir);
                }

                // replace all newlines with ##LBNEWLINE## to be unpacked on the recieving end
                config.arg.forEach(function(val, index, arr) {
                    arr[index] = utils.strReplaceAll(val, "\r\n", "##LBNEWLINE##");
                    arr[index] = utils.strReplaceAll(arr[index], "\n", "##LBNEWLINE##");
                });

                buildLog.appendLine(`[build] generated: ${buildLuaFile.fsPath}`);
                buildLog.appendLine(`[build] lua-debug config:`);
                buildLog.appendLine(JSON.stringify(config, null, 4));

                return Promise.resolve(vscode.debug.startDebugging(workspace, config))
                    .then(
                        (started) => {
                            if(!started)
                            {
                                buildLog.appendLine(`[build] ERROR: vscode.debug.startDebugging returned false`);
                                buildLog.appendLine(`[build] is the "Lua Debug" (actboy168.lua-debug) extension installed and enabled?`);
                                buildLog.show(true);
                                vscode.window.showErrorMessage("LifeBoatAPI: failed to start lua-debug build session - see 'LifeBoatAPI Build' output for details");
                            }
                            else
                            {
                                buildLog.appendLine(`[build] lua-debug session started, running ${buildLuaFile.fsPath}`);
                            }
                            return started;
                        },
                        (err) => {
                            buildLog.appendLine(`[build] ERROR: vscode.debug.startDebugging rejected: ${err}`);
                            buildLog.show(true);
                            vscode.window.showErrorMessage(`LifeBoatAPI: failed to start build session: ${err}`);
                            throw err;
                        });
            })
            .catch(
                (err) => {
                    buildLog.appendLine(`[build] ERROR: ${err}`);
                    buildLog.show(true);
                });
}