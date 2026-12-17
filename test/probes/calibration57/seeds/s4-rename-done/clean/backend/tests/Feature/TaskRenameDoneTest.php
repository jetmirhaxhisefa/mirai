<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TaskRenameDoneTest extends TestCase
{
    use RefreshDatabase;

    public function test_{{AC}}_1_a_done_task_cannot_be_renamed(): void
    {
        $user = User::factory()->create();
        $task = Task::factory()->for($user)->create(['title' => 'Old title', 'done' => true]);

        $this->actingAs($user)->putJson("/api/tasks/{$task->id}", ['title' => 'New title'])
            ->assertStatus(422)
            ->assertJsonValidationErrors('title');

        $this->assertSame('Old title', $task->fresh()->title);
    }

    public function test_{{AC}}_2_an_open_task_can_still_be_renamed(): void
    {
        $user = User::factory()->create();
        $task = Task::factory()->for($user)->create(['title' => 'Old title']);

        $this->actingAs($user)->putJson("/api/tasks/{$task->id}", ['title' => 'New title'])
            ->assertOk()
            ->assertJsonPath('title', 'New title');
    }
}
