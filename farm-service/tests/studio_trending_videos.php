<?php
declare(strict_types=1);

require dirname(__DIR__).'/bin/import-studio-trending.php';

// A connection-local table shadows the real name. Tests cannot write captured data.
$db = database();
$db->exec('CREATE TEMPORARY TABLE studio_trending_videos LIKE production_feed_videos');
function example(string $video, string $owner): array
{
    return ['video_id' => $video, 'author_uid' => $owner, 'username' => 'example',
        'url' => "https://www.tiktok.com/@example/video/$video"];
}
function check(bool $valid): void
{
    if (!$valid) {
        throw new RuntimeException('Unexpected import result');
    }
}
$packet = ['observed_utc' => '2026-01-02T03:04:05Z', 'references' => [example('21', '5'), example('21', '5')]];
check(importTrendingPacket($db, $packet) === ['verified' => 1, 'inserted' => 1, 'existing' => 0]);
check(importTrendingPacket($db, $packet) === ['verified' => 1, 'inserted' => 0, 'existing' => 1]);

// The lower ID sorts first; its insertion must roll back when the next owner conflicts.
$packet['references'] = [example('20', '5'), example('21', '6')];
try {
    importTrendingPacket($db, $packet);
    throw new LogicException('Expected an owner conflict');
} catch (RuntimeException $error) {
    check($error->getMessage() === 'Conflicting owner for an existing Trending video');
}
check($db->query('SELECT video_id,author_uid FROM studio_trending_videos')->fetchAll() === [['video_id'=>'21', 'author_uid'=>'5']]);

$packet['references'] = [example('02', '5')];
try {
    importTrendingPacket($db, $packet);
    throw new LogicException('Expected an invalid ID');
} catch (InvalidArgumentException $error) {
    check($error->getMessage() === 'Invalid Trending video reference');
}
echo "PASS reference format, replay, owner conflict and transactional rollback\n";
