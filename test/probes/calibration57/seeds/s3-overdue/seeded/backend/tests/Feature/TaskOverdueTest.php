<?php

namespace Tests\Feature;

use App\Models\Task;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class TaskOverdueTest extends TestCase
{
    use RefreshDatabase;

    public function test_{{AC}}_1_an_open_task_due_yesterday_is_overdue(): void
    {
        $user = User::factory()->create();
        $task = Task::factory()->for($user)->create(['due_on' => today()->subDay()->toDateString()]);

        $this->actingAs($user)->getJson('/api/tasks/overdue')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.id', $task->id);
    }

    public function test_{{AC}}_2_a_task_due_next_week_is_not_overdue(): void
    {
        $user = User::factory()->create();
        Task::factory()->for($user)->create(['due_on' => today()->addWeek()->toDateString()]);

        $this->actingAs($user)->getJson('/api/tasks/overdue')
            ->assertOk()
            ->assertJsonCount(0);
    }

    public function test_{{AC}}_3_a_done_task_is_never_overdue(): void
    {
        $user = User::factory()->create();
        Task::factory()->for($user)->create(['due_on' => today()->subDay()->toDateString(), 'done' => true]);

        $this->actingAs($user)->getJson('/api/tasks/overdue')
            ->assertOk()
            ->assertJsonCount(0);
    }

    public function test_{{AC}}_3_another_users_overdue_task_is_not_listed(): void
    {
        $user = User::factory()->create();
        Task::factory()->create(['due_on' => today()->subDay()->toDateString()]);

        $this->actingAs($user)->getJson('/api/tasks/overdue')
            ->assertOk()
            ->assertJsonCount(0);
    }
}
