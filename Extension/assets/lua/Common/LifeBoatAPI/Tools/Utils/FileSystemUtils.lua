-- Author: Nameous Changey
-- GitHub: https://github.com/nameouschangey/STORMWORKS_VSCodeExtension
-- Workshop: https://steamcommunity.com/id/Bilkokuya/myworkshopfiles/?appid=573090
--- Developed using LifeBoatAPI - Stormworks Lua plugin for VSCode - https://code.visualstudio.com/download (search "Stormworks Lua with LifeboatAPI" extension)
--- If you have any issues, please report them here: https://github.com/nameouschangey/STORMWORKS_VSCodeExtension/issues - by Nameous Changey

require("LifeBoatAPI.Tools.Utils.Base")
require("LifeBoatAPI.Tools.Utils.TableUtils")
require("LifeBoatAPI.Tools.Utils.Filepath")

-- path/OS detection, so the tools work on both Windows and POSIX (Linux/macOS) hosts
-- package.config first char is the directory separator ("/" on POSIX, "\\" on Windows)
LifeBoatAPI.Tools.FileSystemUtils = {

    ---true when running under a POSIX-style OS (anything that isn't Windows)
    isPosix = function()
        return package.config:sub(1,1) ~= "\\"
    end;

    --- Copies the given source file to the given destination filepath
    ---@param sourceFilepath Filepath
    ---@param destinationFilepath Filepath
    copyFile = function(sourceFilepath, destinationFilepath)
        local fileContents = LifeBoatAPI.Tools.FileSystemUtils.readAllText(sourceFilepath)
        LifeBoatAPI.Tools.FileSystemUtils.writeAllText(destinationFilepath, fileContents)
    end;

    ---@param filepath Filepath
    openForWrite = function(filepath)
        if LifeBoatAPI.Tools.FileSystemUtils.isPosix() then
            os.execute('mkdir -p "' .. filepath:directory():linux() .. '"')
        else
            os.execute("\"mkdir \"" .. filepath:directory():win() .. "\" 2>nul\"")
        end
        local file = io.open(filepath:linux(), "wb")
        return file
    end;

    ---reads all text from a file and returns it as a string
    ---@param filePath Filepath path to read from
    ---@return string text from the file
    readAllText = function(filePath)
        local file = io.open(filePath:linux(), "r")
        local data = file:read("*a")
        file:close()
        return data
    end;

    ---writes the given text to a file, overwriting the existing file
    ---@param text string text to write to the file
    ---@param filePath Filepath path to write to
    writeAllText = function(filePath, text)
        local outputFileHandle = LifeBoatAPI.Tools.FileSystemUtils.openForWrite(filePath)
        outputFileHandle:write(text)
        outputFileHandle:close()
    end;

    ---@param dirPath Filepath directory to search in
    ---@return string[] list of directory paths
    findDirsInDir = function (dirPath)
        return LifeBoatAPI.Tools.FileSystemUtils.findPathsInDir(dirPath, true)
    end;

    ---@param dirPath Filepath directory to search in
    ---@return string[] list of filepaths
    findFilesInDir = function (dirPath)
        return LifeBoatAPI.Tools.FileSystemUtils.findPathsInDir(dirPath, false)
    end;

    ---@param dirPath Filepath directory to search in
    ---@param dirsOnly boolean true to list directories, false to list files
    ---@return string[] list of filepaths
    findPathsInDir = function (dirPath, dirsOnly)
        local result = {}
        local processCommand
        if LifeBoatAPI.Tools.FileSystemUtils.isPosix() then
            -- find handles both listings; -type d for dirs, -type f for files
            processCommand = 'find "' .. dirPath:linux() .. '" -maxdepth 1 ' .. (dirsOnly and '-type d' or '-type f') .. ' 2>/dev/null'
        else
            processCommand = 'dir "'..dirPath:win()..'" /b ' .. (dirsOnly and '/ad' or '/a-d') .. ' 2>nul'
        end
        local process = io.popen(processCommand)

        for filename in process:lines() do
            -- strip leading ./ (or plain dir path) that find prefixes entries with, keep bare names like `dir /b` returns
            filename = filename:gsub("^" .. LifeBoatAPI.Tools.StringUtils.escape(dirPath:linux()) .. "/?", "")
            if filename ~= dirPath:linux() and filename ~= "" then
                result[#result+1] = filename
            end
        end
        process:close()
        return result
    end;

    ---@param dirPath Filepath root to start search in
    ---@return Filepath[] list of filepaths in all subfolders
    findFilesRecursive = function (dirPath, ignore, extensions, addedDirs)
        addedDirs = addedDirs or ""
        local files = {}

        local filesInDir = LifeBoatAPI.Tools.FileSystemUtils.findFilesInDir(dirPath)
        for i=1, #filesInDir do
            local filename = filesInDir[i]
            local ext = LifeBoatAPI.Tools.StringUtils.split(filename, ".")
            if (not extensions or extensions[ext[2]]) then
                local file = dirPath:add("/" .. filename)
                files[#files+1] = file
            end
        end

        local dirsInDir = LifeBoatAPI.Tools.FileSystemUtils.findDirsInDir(dirPath)
        for i=1, #dirsInDir do
            local dirname = dirsInDir[i]
            local addedDir = addedDirs .. "/" .. dirname
            if not ignore or (not ignore[dirname] and not ignore[addedDir]) then
                local dir = dirPath:add("/" .. dirname)
                local filesInDir = LifeBoatAPI.Tools.FileSystemUtils.findFilesRecursive(dir, ignore, extensions, addedDir)
                LifeBoatAPI.Tools.TableUtils.iaddRange(files, filesInDir)
            end
        end
        
        return files
    end;
}